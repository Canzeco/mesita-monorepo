// business-payments-get's `special` block (MESITA-7726): what Business ›
// Payments shows of Special vouchers. Present ONLY for a client that sent
// `special: true` while the Special gate is on (special.ts specialShown);
// every other caller gets the answer it got before Special existed.
//
// It is one block beside the page's own keys, never inside them: Special
// capacity is not the balance limit (`credit_limit`, `credit_lines`,
// `credit_line_catalog`), and a Special voucher is not an owner's switch
// (`catalog`, `settings`, `stock`).
//
//   capacity  Mesita Capital and what is in use of it, in the place's money
//   capacity_partial  the same, less what an advance paid to another owner
//             may still sell; set instead of `capacity` while the place has one
//   lines     the place's special lines, as `credit_lines` reads the standard
//   catalog   the request box for Mesita Capital: sizes, its own terms
//   decision  Mesita's newest unread decision on a Mesita Capital request
//   advance   whether a Mesita Capital purchase is open: selling | sold_out | paused | none
//   stopped   why nothing Special sells whatever the advances say, or null
//             (specialStoppedFrom); only with null does 0 left mean sold out
//   offers    Special Small and Special Big: price, credit, how one sale
//             divides (your_share_cents + mesita_share_cents = price_cents)
//             and how many are left
//
// Every amount is computed here or in SQL; a client divides nothing. Nothing
// here writes, and nothing here moves money. The Mesita Capital' bank
// references (special_advances_list carries them, for Admin) never leave this
// file: only sums and statuses are read from that answer.
//
// AN ADVANCE PAID TO ANOTHER OWNER (MESITA-7792). What an open advance may
// still sell is its face less what it sold, and the face is twice what was
// paid by default. So while the place has an advance that is not closed and
// was paid to anyone but its owner now (`payee_owner_id`, MESITA-7767), no
// figure here carries that advance's open face: `capacity` is null,
// `capacity_partial` counts everything else in use, and every `left_count` is
// null. The credit guests hold and the credit being paid for are always
// counted: that is food the place owes, whoever sold it. Selling is decided
// in SQL and is untouched.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import type { SpecialAdvanceStatus } from "../admin/special-advances.ts";
import { specialSplit } from "../wallet/fee.ts";
import { type SpecialConfig } from "../wallet/money.ts";
import { moneyState, SPECIAL_VOUCHER_KEYS, type SpecialVoucherKey } from "../wallet/money-state.ts";
import { readSpecialConfig, readSpecialLeftMany, type SpecialLeft } from "../wallet/special.ts";
import { specialLines, specialOfferFrom, type VoucherCatalogLine } from "../wallet/vouchers.ts";
import type { VoucherBonusBps } from "../wallet/money.ts";
import { type CreditDecisionNotice, type CreditLineRow, readUnreadDecision, SPECIAL_TERMS_VERSION } from "./credit-lines.ts";
import { type CreditLineCatalog, markCatalogOptions, readCreditTerms } from "./credit-lines-catalog.ts";
import { type CreditLineView, lineViews } from "./credit-lines-views.ts";
import type { PaymentSettings } from "./payments-settings.ts";

/** Whether the place has a Mesita Capital purchase open, by the best one it has:
 *  `selling` (one sells now), `sold_out` (none has room for a voucher),
 *  `paused` (Mesita paused every open one) or `none` (none, or all closed). */
export type SpecialAdvanceState = "selling" | "sold_out" | "paused" | "none";

/** Why nothing Special sells at the place, whatever its Mesita Capital say:
 *  `owner` (the new owner has not signed), `guarantor` (theirs has not),
 *  `closing` (the place is leaving), `no_capacity` (no live Special
 *  capacity), `stripe` (its account takes no charges), `mesita` (Mesita
 *  paused voucher sales), `vouchers_off` (Small and Big are both off, which
 *  turns Prepayments off) or `other`. */
export type SpecialStopped = "owner" | "guarantor" | "closing" | "no_capacity" | "stripe" | "mesita" | "vouchers_off" | "other";

/** One Special voucher as the place reads it. `your_share_cents` and
 *  `mesita_share_cents` add up to `price_cents` (fee.ts specialSplit, the
 *  split the sale itself stores). `left_count` is null when it could not be
 *  read. */
export type SpecialOfferView = {
  voucher: SpecialVoucherKey;
  price_cents: number;
  bonus_cents: number;
  credit_cents: number;
  your_share_cents: number;
  mesita_share_cents: number;
  left_count: number | null;
};

/** Mesita Capital in the place's money: the live limit and what is in use
 *  of it (credit sold out of Mesita Capital that guests still hold, credit
 *  being paid for, and what the open advances may still sell). */
export type SpecialCapacityView = { limit_cents: number; used_cents: number; currency: string };

export type SpecialPaymentsBlock = {
  /** Null when unread, and while an open advance was paid to another owner. */
  capacity: SpecialCapacityView | null;
  /** Set only while an open advance was paid to another owner: the limit, and
   *  what is in use without what that advance may still sell. */
  capacity_partial: SpecialCapacityView | null;
  lines: CreditLineView[];
  catalog: (Omit<CreditLineCatalog, "options"> & { options: ReturnType<typeof markCatalogOptions>; can_request: boolean; blocked_by: string | null; signer: { name: string | null; email: string | null } }) | null;
  decision: CreditDecisionNotice | null;
  advance: SpecialAdvanceState;
  stopped: SpecialStopped | null;
  offers: SpecialOfferView[];
};

/** The place's state from its advances' statuses. Pure. */
export function advanceState(statuses: readonly SpecialAdvanceStatus[]): SpecialAdvanceState {
  if (statuses.includes("selling")) return "selling";
  if (statuses.includes("sold_out")) return "sold_out";
  if (statuses.includes("paused")) return "paused";
  return "none";
}

/** internal.special_place_stop's codes as the place reads them. */
const PLACE_STOP: Record<string, SpecialStopped> = {
  owner_not_current: "owner",
  guarantor_missing: "guarantor",
  place_closing: "closing",
  no_special_capacity: "no_capacity",
};

/** Why nothing Special sells, or null. The place's own stop (SQL) first, as
 *  the page puts a new owner before the rest; then the guest's own rule,
 *  specialOfferFrom over moneyState, so the place never reads "N left" while
 *  every purchase is refused. The count is left out: sold out is not a stop.
 *  Pure. */
export function specialStoppedFrom(i: {
  stop: string | null;
  settings: PaymentSettings;
  charging: boolean;
  /** Mesita's pause of every sale (money_config.buying_paused). */
  paused: boolean;
  currency: string;
  config: SpecialConfig;
}): SpecialStopped | null {
  if (i.stop) return PLACE_STOP[i.stop] ?? "other";
  const state = moneyState(i.settings, { charges_enabled: i.charging }, null, { special: true }).special;
  if (!state) return null;
  const { offers } = specialOfferFrom({ config: i.config, left: null }, state, { currency: i.currency, paused: i.paused });
  if (offers.some((o) => o.on_sale)) return null;
  switch (offers[0].reason) {
    case "needs_account":
      return "stripe";
    case "paused":
      return "mesita";
    case "off":
      // The place's switches are the reason only when nothing else is in the
      // way: turning one on must be enough to sell.
      if (i.settings.admin_vouchers_off === true || i.paused) return "mesita";
      return i.charging ? "vouchers_off" : "stripe";
    default:
      return "other";
  }
}

/** The Special offers a place reads: each key's line, how one sale of it
 *  divides and how many are left. Pure. `left` null: the count is unknown. */
export function specialOfferViews(
  lines: Record<SpecialVoucherKey, VoucherCatalogLine>,
  config: Pick<SpecialConfig, "place_share_bps">,
  left: SpecialLeft | null,
): SpecialOfferView[] {
  return SPECIAL_VOUCHER_KEYS.map((k) => {
    const split = specialSplit(lines[k].price_cents, config.place_share_bps);
    return {
      voucher: k,
      price_cents: lines[k].price_cents,
      bonus_cents: lines[k].bonus_cents,
      credit_cents: lines[k].credit_cents,
      your_share_cents: split.place_cents,
      mesita_share_cents: split.share_cents,
      left_count: left ? Math.max(0, Math.floor(left[k] ?? 0)) : null,
    };
  });
}

const cents = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/** What Business reads of one place's use of Mesita Capital. `former_owner`
 *  is true while the place has an advance that is not closed and was paid to
 *  anyone but its owner now; then `capacity` is null and `capacity_partial`
 *  leaves that advance's open face out. */
export type SpecialUse = {
  capacity: SpecialCapacityView | null;
  capacity_partial: SpecialCapacityView | null;
  former_owner: boolean;
  advance: SpecialAdvanceState;
  stop: string | null;
};

/** One place's row and its advances out of special_advances_list's answer,
 *  as the place's owner now (`ownerId`, null when it has none or it could not
 *  be read) may read them. Only numbers, statuses and the stop's code are
 *  taken. Pure. */
export function specialUseFrom(answer: unknown, placeId: string, currency: string, ownerId: string | null): SpecialUse | null {
  if (!answer || typeof answer !== "object") return null;
  const a = answer as { places?: unknown; advances?: unknown };
  const place = (Array.isArray(a.places) ? a.places : []).find((p) => (p as { place_id?: unknown })?.place_id === placeId) as Record<string, unknown> | undefined;
  if (!place) return null;
  const advances = (Array.isArray(a.advances) ? a.advances : [])
    .filter((x) => (x as { place_id?: unknown })?.place_id === placeId) as Array<Record<string, unknown>>;
  // An advance with no payee read, or a place with no owner, is nobody's here.
  const others = advances.filter((x) => String(x.status) !== "closed" && (ownerId === null || x.payee_owner_id !== ownerId));
  const former_owner = others.length > 0;
  const othersOpen = others.reduce((sum, x) => sum + cents(x.remaining_face_cents), 0);
  const view = (openFace: number): SpecialCapacityView => ({
    limit_cents: cents(place.limit_cents),
    used_cents: cents(place.linked_owed_cents) + cents(place.in_flight_cents) + openFace,
    currency: currency.toUpperCase(),
  });
  return {
    capacity: former_owner ? null : view(cents(place.open_face_cents)),
    capacity_partial: former_owner ? view(Math.max(0, cents(place.open_face_cents) - othersOpen)) : null,
    former_owner,
    advance: advanceState(advances.map((x) => String(x.status)) as SpecialAdvanceStatus[]),
    stop: typeof place.stop === "string" && place.stop ? place.stop : null,
  };
}

/** The count of vouchers left as Business may read it: null (unknown) unless
 *  the place's use was read and no open advance was paid to another owner,
 *  because the count times a voucher's credit is that advance's open face.
 *  Pure. */
export function specialLeftShown(use: Pick<SpecialUse, "former_owner"> | null, left: SpecialLeft | null): SpecialLeft | null {
  return use && !use.former_owner ? left : null;
}

/** The block for one place. Each part reads apart: a failed part is logged
 *  and reads empty (null, [] or "none"), so one failure never hides the
 *  rest, and never the page. */
export async function readSpecialBlock(
  admin: SupabaseClient,
  i: {
    placeId: string;
    livemode: boolean;
    currency: string;
    /** The place's special lines, already read by the page. */
    lines: readonly CreditLineRow[] | null;
    /** The balance limit's request box before its sizes are marked: today's
     *  rate and the catalog amounts, shared by both capacities. */
    catalogBase: CreditLineCatalog | null;
    /** Why a request of this kind is refused now, or null (creditLineBlock). */
    block: (pending: boolean, approvedWaiting: boolean) => string | null;
    signer: { name: string | null; email: string | null };
    bonus: VoucherBonusBps;
    /** The page's own sale state: what stops a guest's purchase. */
    settings: PaymentSettings;
    charging: boolean;
    paused: boolean;
  },
): Promise<SpecialPaymentsBlock> {
  const quiet = <T>(what: string, fallback: T) => (err: unknown): T => {
    console.error(`[business-payments-get] special ${what}: ${errorMessage(err)}`);
    return fallback;
  };
  const [use, config, left, terms, decision] = await Promise.all([
    Promise.all([
      Promise.resolve(admin.rpc("special_advances_list", { p_place_id: i.placeId, p_livemode: i.livemode })),
      // The place's owner now. Unread, it is nobody: every open advance then
      // reads as another owner's.
      Promise.resolve(admin.from("place_members").select("consumer_id").eq("place_id", i.placeId).eq("role", "owner").is("revoked_at", null).maybeSingle())
        .then(({ data, error }) => {
          if (error) throw new Error(error.message);
          return (data as { consumer_id: string } | null)?.consumer_id ?? null;
        }).catch(quiet("owner", null)),
    ]).then(([{ data, error }, ownerId]) => {
      if (error) throw new Error(error.message);
      return specialUseFrom(data, i.placeId, i.currency, ownerId);
    }).catch(quiet("use", null)),
    readSpecialConfig(admin).catch(quiet("config", null)),
    readSpecialLeftMany(admin, [i.placeId], i.livemode).then((m) => m.get(i.placeId) ?? null).catch(quiet("left", null)),
    readCreditTerms(admin, SPECIAL_TERMS_VERSION).catch(quiet("terms", null)),
    readUnreadDecision(admin, i.placeId, i.livemode, "special").catch(quiet("decision", null)),
  ]);
  const views = i.lines ? lineViews(i.lines, i.currency, new Map()) : [];
  const blocked_by = i.block(views.some((l) => l.state === "pending"), views.some((l) => l.state === "approved"));
  return {
    capacity: use?.capacity ?? null,
    capacity_partial: use?.capacity_partial ?? null,
    lines: views,
    catalog: i.catalogBase && terms
      ? {
        ...i.catalogBase,
        terms: { version: terms.version, text: terms.text },
        options: markCatalogOptions(i.catalogBase.options, i.lines, i.catalogBase.fx?.rate ?? null),
        can_request: blocked_by === null,
        blocked_by,
        signer: i.signer,
      }
      : null,
    decision,
    advance: use?.advance ?? "none",
    // Without the config there are no offers, so no row to give a reason for.
    stopped: config
      ? specialStoppedFrom({ stop: use?.stop ?? null, settings: i.settings, charging: i.charging, paused: i.paused, currency: i.currency.toLowerCase(), config })
      : null,
    offers: config ? specialOfferViews(specialLines(i.currency.toLowerCase(), { ...i.bonus, special: config }), config, specialLeftShown(use, left)) : [],
  };
}

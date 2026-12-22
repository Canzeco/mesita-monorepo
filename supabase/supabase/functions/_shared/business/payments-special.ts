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
//   capacity  Special capacity and what is in use of it, in the place's money
//   lines     the place's special lines, as `credit_lines` reads the standard
//   catalog   the request box for Special capacity: sizes, its own terms
//   decision  Mesita's newest unread decision on a Special capacity request
//   advance   whether a Menu Advance is open: selling | sold_out | paused | none
//   offers    Special Small and Special Big: price, credit, how one sale
//             divides (your_share_cents + mesita_share_cents = price_cents)
//             and how many are left
//
// Every amount is computed here or in SQL; a client divides nothing. Nothing
// here writes, and nothing here moves money. The Menu Advances' bank
// references (special_advances_list carries them, for Admin) never leave this
// file: only sums and statuses are read from that answer.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import type { SpecialAdvanceStatus } from "../admin/special-advances.ts";
import { specialSplit } from "../wallet/fee.ts";
import { type SpecialConfig } from "../wallet/money.ts";
import { SPECIAL_VOUCHER_KEYS, type SpecialVoucherKey } from "../wallet/money-state.ts";
import { readSpecialConfig, readSpecialLeftMany, type SpecialLeft } from "../wallet/special.ts";
import { specialLines, type VoucherCatalogLine } from "../wallet/vouchers.ts";
import type { VoucherBonusBps } from "../wallet/money.ts";
import { type CreditDecisionNotice, type CreditLineRow, readUnreadDecision, SPECIAL_TERMS_VERSION } from "./credit-lines.ts";
import { type CreditLineCatalog, markCatalogOptions, readCreditTerms } from "./credit-lines-catalog.ts";
import { type CreditLineView, lineViews } from "./credit-lines-views.ts";

/** Whether the place has a Menu Advance open, by the best one it has:
 *  `selling` (one sells now), `sold_out` (none has room for a voucher),
 *  `paused` (Mesita paused every open one) or `none` (none, or all closed). */
export type SpecialAdvanceState = "selling" | "sold_out" | "paused" | "none";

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

/** Special capacity in the place's money: the live limit and what is in use
 *  of it (credit sold out of Menu Advances that guests still hold, credit
 *  being paid for, and what the open advances may still sell). */
export type SpecialCapacityView = { limit_cents: number; used_cents: number; currency: string };

export type SpecialPaymentsBlock = {
  capacity: SpecialCapacityView | null;
  lines: CreditLineView[];
  catalog: (Omit<CreditLineCatalog, "options"> & { options: ReturnType<typeof markCatalogOptions>; can_request: boolean; blocked_by: string | null; signer: { name: string | null; email: string | null } }) | null;
  decision: CreditDecisionNotice | null;
  advance: SpecialAdvanceState;
  offers: SpecialOfferView[];
};

/** The place's state from its advances' statuses. Pure. */
export function advanceState(statuses: readonly SpecialAdvanceStatus[]): SpecialAdvanceState {
  if (statuses.includes("selling")) return "selling";
  if (statuses.includes("sold_out")) return "sold_out";
  if (statuses.includes("paused")) return "paused";
  return "none";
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

/** One place's row and its advances' statuses out of special_advances_list's
 *  answer. Only numbers and statuses are taken. Pure. */
export function specialUseFrom(answer: unknown, placeId: string, currency: string): { capacity: SpecialCapacityView; advance: SpecialAdvanceState } | null {
  if (!answer || typeof answer !== "object") return null;
  const a = answer as { places?: unknown; advances?: unknown };
  const place = (Array.isArray(a.places) ? a.places : []).find((p) => (p as { place_id?: unknown })?.place_id === placeId) as Record<string, unknown> | undefined;
  if (!place) return null;
  const statuses = (Array.isArray(a.advances) ? a.advances : [])
    .filter((x) => (x as { place_id?: unknown })?.place_id === placeId)
    .map((x) => String((x as { status?: unknown }).status)) as SpecialAdvanceStatus[];
  return {
    capacity: {
      limit_cents: cents(place.limit_cents),
      used_cents: cents(place.linked_owed_cents) + cents(place.in_flight_cents) + cents(place.open_face_cents),
      currency: currency.toUpperCase(),
    },
    advance: advanceState(statuses),
  };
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
  },
): Promise<SpecialPaymentsBlock> {
  const quiet = <T>(what: string, fallback: T) => (err: unknown): T => {
    console.error(`[business-payments-get] special ${what}: ${errorMessage(err)}`);
    return fallback;
  };
  const [use, config, left, terms, decision] = await Promise.all([
    Promise.resolve(admin.rpc("special_advances_list", { p_place_id: i.placeId, p_livemode: i.livemode }))
      .then(({ data, error }) => {
        if (error) throw new Error(error.message);
        return specialUseFrom(data, i.placeId, i.currency);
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
    offers: config ? specialOfferViews(specialLines(i.currency.toLowerCase(), { ...i.bonus, special: config }), config, left) : [],
  };
}

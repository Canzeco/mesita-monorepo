// business-payments-get's `special` block (MESITA-7726): what Business ›
// Payments shows of Mesita Capital. Present ONLY for a client that sent
// `special: true` while the flag `mesita_capital` is on.
//
// It is one block beside the page's own keys, never inside them: Mesita
// Capital is not the balance limit (`credit_limit`, `credit_lines`,
// `credit_line_catalog`).
//
//   capacity  Mesita Capital and what is in use of it, in the place's money
//   capacity_partial  the same, less what is open of an advance paid to
//             another owner; set instead of `capacity` while the place has one
//   lines     the place's special lines, as `credit_lines` reads the standard
//   catalog   the request box for Mesita Capital: sizes, its own terms
//   decision  Mesita's newest unread decision on a Mesita Capital request
//
// Every amount is computed here or in SQL; a client divides nothing. Nothing
// here writes, and nothing here moves money. The bank references
// (special_advances_list carries them, for Admin) never leave this file: only
// sums and statuses are read from that answer.
//
// AN ADVANCE PAID TO ANOTHER OWNER (MESITA-7792). What is open of an advance
// is its face less what it sold, and the face is twice what was paid by
// default. So while the place has an advance that is not closed and was paid
// to anyone but its owner now (`payee_owner_id`, MESITA-7767), no figure here
// carries that advance's open face: `capacity` is null and `capacity_partial`
// counts everything else in use. Whose an advance is, is one rule
// (wallet/special-payee.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { paidToAnotherOwner, readPlaceOwnerId } from "../wallet/special-payee.ts";
import { type CreditDecisionNotice, type CreditLineRow, readUnreadDecision, SPECIAL_TERMS_VERSION } from "./credit-lines.ts";
import { type CreditLineCatalog, markCatalogOptions, readCreditTerms } from "./credit-lines-catalog.ts";
import { type CreditLineView, lineViews } from "./credit-lines-views.ts";

/** Mesita Capital in the place's money: the live limit and what is in use
 *  of it (credit sold out of Mesita Capital that guests still hold, credit
 *  being paid for, and what the open advances may still sell). */
export type CapitalCapacityView = { limit_cents: number; used_cents: number; currency: string };

export type CapitalBlock = {
  /** Null when unread, and while an open advance was paid to another owner. */
  capacity: CapitalCapacityView | null;
  /** Set only while an open advance was paid to another owner: the limit, and
   *  what is in use without what that advance may still sell. */
  capacity_partial: CapitalCapacityView | null;
  lines: CreditLineView[];
  catalog: (Omit<CreditLineCatalog, "options"> & { options: ReturnType<typeof markCatalogOptions>; can_request: boolean; blocked_by: string | null; signer: { name: string | null; email: string | null } }) | null;
  decision: CreditDecisionNotice | null;
};

const cents = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/** What Business reads of one place's use of Mesita Capital. `former_owner`
 *  is true while the place has an advance that is not closed and was paid to
 *  anyone but its owner now; then `capacity` is null and `capacity_partial`
 *  leaves that advance's open face out. */
export type CapitalUse = {
  capacity: CapitalCapacityView | null;
  capacity_partial: CapitalCapacityView | null;
  former_owner: boolean;
};

/** One place's row and its advances out of special_advances_list's answer,
 *  as the place's owner now (`ownerId`, null when it has none or it could not
 *  be read) may read them. Only numbers and statuses are taken. Pure. */
export function capitalUseFrom(answer: unknown, placeId: string, currency: string, ownerId: string | null): CapitalUse | null {
  if (!answer || typeof answer !== "object") return null;
  const a = answer as { places?: unknown; advances?: unknown };
  const place = (Array.isArray(a.places) ? a.places : []).find((p) => (p as { place_id?: unknown })?.place_id === placeId) as Record<string, unknown> | undefined;
  if (!place) return null;
  const advances = (Array.isArray(a.advances) ? a.advances : [])
    .filter((x) => (x as { place_id?: unknown })?.place_id === placeId) as Array<Record<string, unknown>>;
  // An advance with no payee read, or a place with no owner, is nobody's here
  // (the one rule, special-payee.ts).
  const others = advances.filter((x) => paidToAnotherOwner(x, ownerId));
  const former_owner = others.length > 0;
  const othersOpen = others.reduce((sum, x) => sum + cents(x.remaining_face_cents), 0);
  const view = (openFace: number): CapitalCapacityView => ({
    limit_cents: cents(place.limit_cents),
    used_cents: cents(place.linked_owed_cents) + cents(place.in_flight_cents) + openFace,
    currency: currency.toUpperCase(),
  });
  return {
    capacity: former_owner ? null : view(cents(place.open_face_cents)),
    capacity_partial: former_owner ? view(Math.max(0, cents(place.open_face_cents) - othersOpen)) : null,
    former_owner,
  };
}

/** The block for one place. Each part reads apart: a failed part is logged
 *  and reads empty (null, [] or "none"), so one failure never hides the
 *  rest, and never the page. */
export async function readCapitalBlock(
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
  },
): Promise<CapitalBlock> {
  const quiet = <T>(what: string, fallback: T) => (err: unknown): T => {
    console.error(`[business-payments-get] special ${what}: ${errorMessage(err)}`);
    return fallback;
  };
  const [use, terms, decision] = await Promise.all([
    Promise.all([
      Promise.resolve(admin.rpc("special_advances_list", { p_place_id: i.placeId, p_livemode: i.livemode })),
      // The place's owner now. Unread, it is nobody: every open advance then
      // reads as another owner's.
      readPlaceOwnerId(admin, i.placeId).catch(quiet("owner", null)),
    ]).then(([{ data, error }, ownerId]) => {
      if (error) throw new Error(error.message);
      return capitalUseFrom(data, i.placeId, i.currency, ownerId);
    }).catch(quiet("use", null)),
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
  };
}

// What a place reads about its guests' refunds once its Merchant account
// ended (MESITA-8053): one line a guest, the amount and where it stands. The
// place decides nothing here and has no button: Mesita pays each guest once
// the place paid Mesita.
//
// The place reads less than the guest and staff do. Whether a guest has a
// bank account on file, or why a payout failed, is the guest's and Mesita's
// business: both read here as "with Mesita".

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readGuestNames } from "../rewards/guests.ts";
import { memberName } from "../rewards/rewards.ts";
import { readRefunds, type RefundFacts, refundState } from "./refund.ts";

/** How many the page lists; `more` says there are others. */
export const PLACE_REFUNDS_MAX = 100;

/**  waiting        the place has not paid Mesita
 *   not_recovered  staff could not recover the money; the guest is not paid
 *   with_mesita    the place paid; Mesita has not sent it yet
 *   on_its_way     sent to the guest's bank
 *   paid           in the guest's bank */
export type PlaceRefundState = "waiting" | "not_recovered" | "with_mesita" | "on_its_way" | "paid";

export type PlaceRefundRow = { id: string; guest: string | null; amount_cents: number; currency: string; status: PlaceRefundState };

type Name = { first_name: string | null; last_name: string | null };

/** The rows as the place reads them: a first name and one initial, never an
 *  id, an email or a bank detail. `guest` null: no guest can be named (the
 *  sender of an unclaimed gift is gone, or the account was deleted). Pure. */
export function placeRefundRows(rows: RefundFacts[], names: Map<string, Name>, nowMs: number = Date.now()): PlaceRefundRow[] {
  return rows.flatMap((r) => {
    const at = refundState(r, nowMs);
    if (!at) return [];
    const status: PlaceRefundState = at.state === "waiting" || at.state === "not_recovered" || at.state === "on_its_way" || at.state === "paid" ? at.state : "with_mesita";
    const name = r.consumer_id ? names.get(r.consumer_id) : undefined;
    return [{ id: r.refund_id, guest: memberName(name?.first_name, name?.last_name), amount_cents: r.amount_cents, currency: r.currency.toUpperCase(), status }];
  });
}

/** One ended account's refunds, at most PLACE_REFUNDS_MAX. Throws on a failed read. */
export async function readPlaceRefunds(admin: SupabaseClient, accountId: string, livemode: boolean): Promise<{ rows: PlaceRefundRow[]; more: boolean }> {
  const found = await readRefunds(admin, { livemode, accountId, limit: PLACE_REFUNDS_MAX + 1 });
  const page = found.slice(0, PLACE_REFUNDS_MAX);
  const names = await readGuestNames(admin, [...new Set(page.flatMap((r) => (r.consumer_id ? [r.consumer_id] : [])))]);
  return { rows: placeRefundRows(page, names), more: found.length > PLACE_REFUNDS_MAX };
}

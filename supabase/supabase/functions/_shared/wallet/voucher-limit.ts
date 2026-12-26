// The place's Credits Limit, read from the ledger: the sum of its live credit
// lines, its outstanding credit, and the re-check when a voucher settles
// (MESITA-3947, MESITA-5134, MESITA-5409). Mesita's fee travels with the limit
// but is fee.ts's constant, never read from the lines. Split from vouchers.ts
// (MESITA-7043).

import { readAccount } from "../business/payments.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { placeFeeBps } from "./fee.ts";
import { voucherKindOf } from "./money-state.ts";

/** MESITA-5409: the place's limit (Σ its live credit lines) and Mesita's fee
 *  for it, in one livemode, from place_credit_limit_info. limitCents null =
 *  no such place (the buy refuses); feeBps is the constant, 5% for every
 *  place (fee.ts placeFeeBps), never the rate the line recorded. */
export async function readPlaceCreditTerms(
  admin: SupabaseClient,
  placeId: string,
  livemode: boolean,
): Promise<{ limitCents: number | null; feeBps: number }> {
  const { data, error } = await admin.rpc("place_credit_limit_info", { p_place_id: placeId, p_livemode: livemode });
  if (error) throw new Error(`place_credit_limit_info: ${error.message}`);
  const info = (data ?? null) as { limit_cents?: unknown } | null;
  const limit = info?.limit_cents;
  return {
    limitCents: limit === null || limit === undefined ? null : Number(limit),
    feeBps: placeFeeBps(),
  };
}

/** Which of these places wait for a signature on the Commerce account: a new
 *  owner's (MESITA-7108), or the guarantor's when the text the owner signed
 *  asks for one (MESITA-7125). They sell no credit (wallet_open_purchase
 *  refuses it); a place with no signature at all is not one of them. */
export async function placesAwaitingSignature(admin: SupabaseClient, placeIds: readonly string[]): Promise<Set<string>> {
  if (placeIds.length === 0) return new Set();
  const { data, error } = await admin.rpc("places_awaiting_signature", { p_place_ids: [...placeIds] });
  if (error) throw new Error(`places_awaiting_signature: ${error.message}`);
  return new Set((data ?? []) as string[]);
}

/** MESITA-7108: the Stripe account the place sells credit on now; null when it
 *  has none or a new owner has not confirmed it or a signature is missing. */
export async function sellingAccount(admin: SupabaseClient, placeId: string): Promise<string | null> {
  const [account, awaiting] = await Promise.all([readAccount(admin, placeId), placesAwaitingSignature(admin, [placeId])]);
  return account && account.owner_confirmed !== false && !awaiting.has(placeId) ? account.stripe_account_id : null;
}

/** The place's outstanding credit, Available plus Pending, every guest. */
export async function readPlaceOutstanding(admin: SupabaseClient, placeId: string, currency: string, livemode: boolean): Promise<number> {
  const { data, error } = await admin.rpc("wallet_place_outstanding", { p_place_id: placeId, p_currency: currency, p_livemode: livemode });
  if (error) throw new Error(`wallet_place_outstanding: ${error.message}`);
  return typeof data === "number" ? data : Number(data ?? 0);
}

/** MESITA-7718: the credit that counts against the BALANCE LIMIT: the
 *  outstanding less Special credit (sold out of an advance, it draws on
 *  Mesita Capital and takes none of the balance limit's room). With no
 *  Special credit it is readPlaceOutstanding's number. Every read that
 *  measures a place against its balance limit uses this one, as
 *  wallet_open_purchase, place_credit_room_batch and wallet_bid_place_room
 *  do in SQL. */
export async function readPlaceStandardOutstanding(admin: SupabaseClient, placeId: string, currency: string, livemode: boolean): Promise<number> {
  const { data, error } = await admin.rpc("place_standard_outstanding", { p_place_id: placeId, p_currency: currency, p_livemode: livemode });
  if (error) throw new Error(`place_standard_outstanding: ${error.message}`);
  return typeof data === "number" ? data : Number(data ?? 0);
}

/** MESITA-5134: the Credits Limit again when a voucher settles. A payment
 *  that lands over the limit is KEPT (the guest paid; refusing it after the
 *  charge would be worse) and logged; the next sale is refused with
 *  place_cap. Pure. */
export function settledOverLimit(outstandingCents: number, limitCents: number | null): boolean {
  return limitCents !== null && outstandingCents > limitCents;
}

/** The settlement re-check, best-effort: reads the place's outstanding
 *  credit and limit after the credit landed and logs an over-limit
 *  settlement; never throws (the credit already stands). */
export async function recheckLimitAtSettle(admin: SupabaseClient, purchaseId: string): Promise<boolean> {
  try {
    const { data, error } = await admin.from("wallet_purchases").select("place_id, currency, livemode, voucher").eq("id", purchaseId).maybeSingle();
    if (error || !data) return false;
    const row = data as { place_id: string; currency: string; livemode: boolean; voucher?: string | null };
    // MESITA-7718: a Special purchase draws on its advance, never on the
    // balance limit, so it is not measured against it. One paid late, after
    // its credit was sold again, is cron-wallet-reconcile's report (over face).
    if (voucherKindOf(row.voucher) === "special") return false;
    const [outstanding, terms] = await Promise.all([
      readPlaceStandardOutstanding(admin, row.place_id, row.currency, row.livemode),
      readPlaceCreditTerms(admin, row.place_id, row.livemode),
    ]);
    const limit = terms.limitCents;
    const over = settledOverLimit(outstanding, limit);
    if (over) {
      console.error("[vouchers] settled_over_limit", JSON.stringify({ purchase_id: purchaseId, place_id: row.place_id, outstanding_cents: outstanding, limit_cents: limit }));
    }
    return over;
  } catch (err) {
    console.error("[vouchers] settle_limit_recheck", JSON.stringify({ purchase_id: purchaseId, error: errorMessage(err) }));
    return false;
  }
}

// The credit a guest held at a place whose Commerce account ended
// (MESITA-7124). It spends nowhere: the place owes it, and Mesita pays the
// guest when the place pays Mesita. One commerce_refunds row per account; a
// row with a payout is on its way and is the Refund ticket's (MESITA-7131).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { Balance } from "./wallet.ts";

export type LockedCredit = {
  place_id: string;
  currency: string;
  amount_cents: number;
  /** When the first of these accounts ended. */
  since: string;
};

type RefundRow = {
  amount_cents: number;
  currency: string;
  commerce_accounts: { place_id: string; terminated_at: string } | null;
};

/** One line per place and currency. Pure. */
export function lockedByPlace(rows: RefundRow[]): LockedCredit[] {
  const out = new Map<string, LockedCredit>();
  for (const r of rows) {
    const account = r.commerce_accounts;
    if (!account || r.amount_cents <= 0) continue;
    const key = `${account.place_id}:${r.currency}`;
    const have = out.get(key);
    if (!have) {
      out.set(key, { place_id: account.place_id, currency: r.currency, amount_cents: Number(r.amount_cents), since: account.terminated_at });
    } else {
      have.amount_cents += Number(r.amount_cents);
      if (account.terminated_at < have.since) have.since = account.terminated_at;
    }
  }
  return [...out.values()];
}

/** What this guest is owed and has not been sent. Throws on a failed read. */
export async function readLockedCredit(admin: SupabaseClient, consumerId: string, livemode: boolean): Promise<LockedCredit[]> {
  const { data, error } = await admin.from("commerce_refunds")
    .select("amount_cents, currency, commerce_accounts!inner(place_id, terminated_at)")
    .eq("consumer_id", consumerId).eq("livemode", livemode).is("payout_id", null).gt("amount_cents", 0);
  if (error) throw new Error(`commerce_refunds: ${error.message}`);
  return lockedByPlace((data ?? []) as unknown as RefundRow[]);
}

type Locked = { locked: { amount_cents: number; since: string } | null };

/** Each balance with the credit locked at its place, and a $0 balance for a
 *  place the list does not hold. Locked credit is never in a balance. Pure. */
export function withLocked<B extends Balance & { pinned: boolean }>(balances: B[], locked: LockedCredit[]): Array<(B | (Balance & { pinned: boolean })) & Locked> {
  const left = new Map(locked.map((l) => [`${l.place_id}:${l.currency}`, l]));
  const out: Array<(B | (Balance & { pinned: boolean })) & Locked> = balances.map((b) => {
    const key = `${b.place_id}:${b.currency}`;
    const l = left.get(key);
    left.delete(key);
    return { ...b, locked: l ? { amount_cents: l.amount_cents, since: l.since } : null };
  });
  for (const l of left.values()) {
    out.push({
      place_id: l.place_id,
      currency: l.currency,
      balance_cents: 0,
      available_cents: 0,
      pending_cents: 0,
      spendable_cents: 0,
      last_at: l.since,
      entries: [],
      pinned: false,
      locked: { amount_cents: l.amount_cents, since: l.since },
    });
  }
  return out;
}

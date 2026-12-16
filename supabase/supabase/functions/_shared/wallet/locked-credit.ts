// The credit a guest held at a place whose Commerce account ended
// (MESITA-7124). It spends nowhere, in any state and under any later account
// of that place: the place owes it, and Mesita pays the guest when the place
// pays Mesita. It is locked until its Refund's money leaves Mesita
// (../refunds/refund.ts); a payout that fails or comes back locks it again.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readRefunds, type RefundFacts, refundSent } from "../refunds/refund.ts";
import type { Balance } from "./wallet.ts";

export type LockedCredit = {
  place_id: string;
  currency: string;
  amount_cents: number;
  /** When the first of these accounts ended. */
  since: string;
  /** The Refund tickets it is made of, newest end first. */
  refund_ids: string[];
};

/** One line per place and currency, from what was not sent yet. Pure. */
export function lockedByPlace(rows: Pick<RefundFacts, "refund_id" | "place_id" | "currency" | "amount_cents" | "ended_at" | "payout">[]): LockedCredit[] {
  const out = new Map<string, LockedCredit>();
  for (const r of rows) {
    if (r.amount_cents <= 0 || refundSent(r)) continue;
    const key = `${r.place_id}:${r.currency}`;
    const have = out.get(key);
    if (!have) {
      out.set(key, { place_id: r.place_id, currency: r.currency, amount_cents: r.amount_cents, since: r.ended_at, refund_ids: [r.refund_id] });
    } else {
      have.amount_cents += r.amount_cents;
      have.refund_ids.push(r.refund_id);
      if (r.ended_at < have.since) have.since = r.ended_at;
    }
  }
  return [...out.values()];
}

/** What this guest is owed and has not been sent. Throws on a failed read. */
export async function readLockedCredit(admin: SupabaseClient, consumerId: string, livemode: boolean): Promise<LockedCredit[]> {
  return lockedByPlace(await readRefunds(admin, { livemode, consumerId }));
}

type Locked = { locked: { amount_cents: number; since: string; refund_ids: string[] } | null };

/** Each balance with the credit locked at its place, and a $0 balance for a
 *  place the list does not hold. Locked credit is never in a balance. Pure. */
export function withLocked<B extends Balance & { pinned: boolean }>(balances: B[], locked: LockedCredit[]): Array<(B | (Balance & { pinned: boolean })) & Locked> {
  const left = new Map(locked.map((l) => [`${l.place_id}:${l.currency}`, l]));
  const out: Array<(B | (Balance & { pinned: boolean })) & Locked> = balances.map((b) => {
    const key = `${b.place_id}:${b.currency}`;
    const l = left.get(key);
    left.delete(key);
    return { ...b, locked: l ? { amount_cents: l.amount_cents, since: l.since, refund_ids: l.refund_ids } : null };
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
      locked: { amount_cents: l.amount_cents, since: l.since, refund_ids: l.refund_ids },
    });
  }
  return out;
}

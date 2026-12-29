// A dispute's side effects on the ledger (MESITA-5138, MESITA-5578): the
// voucher flag, the hold on the guest's credit and the lost amount read from
// Stripe. Split out of connect-events.ts (MESITA-7039).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagPurchaseDispute } from "./purchases.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";

/** The purchase rows a dispute's PaymentIntent names (a basket: several). */
export type DisputedPurchase = { id: string; amount_cents: number; voucher: string | null; paid_by?: string | null };

/** The hold on the guest's credit while a purchase is disputed (MESITA-5578).
 *  Open: charge.dispute.created holds min(the guest's credit at the place,
 *  the purchase's face value). Close: released when the dispute closed and
 *  was not lost, ended when it was lost (after the reversal). SQL decides the
 *  amount under the wallet's lock and is replay-safe by the dispute's id. An
 *  error or a refusal throws: the event answers 500 and Stripe retries. */
export async function disputeHold(
  admin: SupabaseClient,
  disputeId: string,
  pi: string,
  close?: "released" | "ended",
): Promise<{ outcome?: string; held_cents?: number; freed_cents?: number }> {
  const fn = close ? "wallet_dispute_hold_close" : "wallet_dispute_hold_open";
  const args: Record<string, unknown> = { p_dispute_id: disputeId, p_payment_intent: pi };
  if (close) args.p_outcome = close;
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  const res = data as { ok?: boolean; code?: string; outcome?: string; held_cents?: number; freed_cents?: number } | null;
  if (!res?.ok) throw new Error(`${fn}: ${res?.code ?? "unknown"}`);
  return res;
}

/** A dispute's status as Stripe holds it now, for a Quick Checkout purchase
 *  (MESITA-8110): events can arrive out of order, and an old "opened" must
 *  not block a voucher whose dispute already ended. A read failure throws. */
export async function disputeStatusNow(stripe: StripeCall, account: string, disputeId: string): Promise<{ status: string | null; over: boolean }> {
  const d = await stripe("GET", `disputes/${encodeURIComponent(disputeId)}`, undefined, { stripeAccount: account });
  const status = typeof d.status === "string" ? d.status : null;
  return { status, over: ["won", "lost", "warning_closed", "charge_refunded"].includes(status ?? "") };
}

/** Flags every voucher purchase on this PaymentIntent with Stripe's own
 *  dispute status, win or lose, open or closed (MESITA-5138) — so Admin
 *  sees a dispute the moment Stripe opens it, not only once a lost one
 *  moves money. A basket's followers share the lead's PI and are flagged
 *  too, like a refund's spread. Never writes a non-voucher (wallet_payments)
 *  row. A read or write failure throws: the event is retried. */
export async function flagVoucherDispute(admin: SupabaseClient, rows: DisputedPurchase[], status: string, createdSec: number | undefined): Promise<void> {
  const ids = rows.filter((r) => r.voucher).map((r) => r.id);
  if (ids.length === 0) return;
  const disputedAt = typeof createdSec === "number" ? new Date(createdSec * 1000).toISOString() : new Date().toISOString();
  const { error } = await flagPurchaseDispute(admin, ids, status, disputedAt);
  if (error) throw new Error(`voucher_dispute_flag: ${error.message}`);
}

/** The disputed amount Stripe has closed as lost on a charge (a charge
 *  carries at most one dispute; the sum is defensive). A read failure
 *  throws: the event is retried. */
export async function lostDisputeCents(stripe: StripeCall, account: string, chargeId: string): Promise<number> {
  const list = await stripe("GET", "disputes", { charge: chargeId, limit: 10 }, { stripeAccount: account });
  const data = Array.isArray(list.data) ? (list.data as Record<string, unknown>[]) : [];
  return data.reduce((sum, d) => sum + (d.status === "lost" && typeof d.amount === "number" ? d.amount : 0), 0);
}

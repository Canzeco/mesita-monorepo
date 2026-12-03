// One voucher purchase's state for its guest, and the guest's own cancel
// (MESITA-5145, the Pay Bill offer): consumer-web-get-voucher-purchase polls
// a purchase every 5 seconds while the bill's Pay button waits on it, and
// consumer-web-cancel-voucher is the bill's "Pay by card instead" after 60
// seconds. Neither re-runs a buy gate (replaying the buy body would).
//
// Both settle the same way the other paths do (purchase-pi.ts): a
// PaymentIntent that succeeded is credited here, once (the RPC is
// replay-safe), with both times (what was paid at once, the bonus 3 hours
// later); a canceled one releases the row. A basket (MESITA-3841): the lead
// and every follower move together.

import { type PurchaseCardRow, type PurchaseStore } from "./purchase-pi.ts";
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { availableAtFor } from "./wallet.ts";

/** What the guest's screen does next: processing (wait), requires_action
 *  (the bank check, inline), paid (the credit applies), failed or expired
 *  (card pay opens again). */
export type PurchaseStatus = "processing" | "requires_action" | "paid" | "failed" | "expired";

const PAID = new Set(["paid", "refunded", "partly_refunded", "needs_review"]);

/** A stored row's status as the screen reads it, before Stripe. Pure. */
export function storedStatus(status: string): PurchaseStatus | null {
  if (PAID.has(status)) return "paid";
  if (status === "failed") return "failed";
  if (status === "expired") return "expired";
  return null;
}

/** Stripe's PaymentIntent status as the screen reads it. Pure. */
export function intentStatus(status: unknown): PurchaseStatus {
  switch (status) {
    case "succeeded":
      return "paid";
    case "requires_action":
    case "requires_confirmation":
      return "requires_action";
    case "canceled":
      return "failed";
    default:
      return "processing";
  }
}

async function rowsOf(store: PurchaseStore, lead: PurchaseCardRow): Promise<PurchaseCardRow[]> {
  return [lead, ...(await store.followers(lead.id))];
}

/** Credits the lead and its followers on a succeeded PaymentIntent, with
 *  both times from `nowMs`. */
async function creditAll(store: PurchaseStore, lead: PurchaseCardRow, pi: string, nowMs: number): Promise<void> {
  for (const r of await rowsOf(store, lead)) {
    await store.credit(r.id, pi, availableAtFor(r.voucher, nowMs, "paid"), availableAtFor(r.voucher, nowMs, "bonus"));
  }
}

async function releaseAll(store: PurchaseStore, lead: PurchaseCardRow, code: string): Promise<void> {
  for (const r of await rowsOf(store, lead)) await store.release(r.id, code);
}

/** The purchase's status for its guest. A row still open with a
 *  PaymentIntent reads it on the place's account: succeeded credits it,
 *  canceled releases it, anything else only answers. */
export async function purchaseStatus(
  store: PurchaseStore,
  stripe: StripeCall,
  row: PurchaseCardRow,
  nowMs: number,
  opts?: { signal?: AbortSignal },
): Promise<PurchaseStatus> {
  const stored = storedStatus(row.status);
  if (stored) return stored;
  const piId = row.stripe_payment_intent_id;
  if (!piId || !row.stripe_account_id) return "processing";
  const pi = await stripe("GET", `payment_intents/${encodeURIComponent(piId)}`, undefined, {
    stripeAccount: row.stripe_account_id,
    signal: opts?.signal,
  });
  const status = intentStatus(pi.status);
  if (status === "paid") await creditAll(store, row, piId, nowMs);
  if (status === "failed") await releaseAll(store, row, "pi_canceled");
  return status;
}

export type CancelResult = { result: "cancelled" | "credited" } | { result: "in_progress" };

/** The guest's "Pay by card instead": cancel the PaymentIntent on the place's
 *  account FIRST, then release the row only when Stripe says canceled. A
 *  PaymentIntent that already succeeded is credited and answers credited
 *  (the guest's credit applies to the bill); one still processing at the
 *  bank answers in_progress (the screen keeps waiting). A row with no
 *  PaymentIntent yet is released. Idempotent. */
export async function cancelPurchase(
  store: PurchaseStore,
  stripe: StripeCall,
  row: PurchaseCardRow,
  nowMs: number,
): Promise<CancelResult> {
  const stored = storedStatus(row.status);
  if (stored === "paid") return { result: "credited" };
  if (stored) return { result: "cancelled" };
  const piId = row.stripe_payment_intent_id;
  const account = row.stripe_account_id;
  if (!piId || !account) {
    await releaseAll(store, row, "guest_cancelled");
    // A twin request may have named a PaymentIntent meanwhile: read again.
    const after = await store.read(row.id);
    if (after && after.status !== "failed" && after.stripe_payment_intent_id) return await cancelPurchase(store, stripe, after, nowMs);
    return { result: "cancelled" };
  }
  const path = `payment_intents/${encodeURIComponent(piId)}`;
  let pi: Record<string, unknown>;
  try {
    pi = await stripe("POST", `${path}/cancel`, { cancellation_reason: "requested_by_customer" }, {
      stripeAccount: account,
      idempotencyKey: `vouchercard-guest-cancel:${row.id}:${piId}`,
    });
  } catch (err) {
    // Stripe refuses to cancel a PaymentIntent that already succeeded (or is
    // processing): read where it stands.
    if (!(err instanceof StripeError) || err.httpStatus !== 400) throw err;
    pi = await stripe("GET", path, undefined, { stripeAccount: account });
  }
  if (pi.status === "succeeded") {
    await creditAll(store, row, piId, nowMs);
    return { result: "credited" };
  }
  if (pi.status === "canceled") {
    await releaseAll(store, row, "guest_cancelled");
    return { result: "cancelled" };
  }
  return { result: "in_progress" };
}

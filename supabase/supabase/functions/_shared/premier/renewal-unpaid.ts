// A Premier year never paid (MESITA-6491, split from renewal-control.ts,
// MESITA-7052): a subscription whose first charge failed is cancelled at
// Stripe now, and the same customer's other renewals get their collection
// back (MESITA-6495).

import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import type { SubscriptionRow } from "./premier-subscriptions.ts";
import { stateOf } from "./subscription-state.ts";
import { resumeOtherCollection } from "./keep-collection.ts";
import type { RenewalDeps } from "./renewal-core.ts";

// ── A first year never paid (MESITA-6491) ──────────────────────────────────

/** Stripe statuses of a subscription whose charge is failing. */
const FAILING = new Set(["past_due", "unpaid", "incomplete"]);

/** True when Stripe says this subscription's charge is failing and none of
 *  its invoices ever took money: a take-over whose first charge failed. The
 *  $0 invoice Stripe opens a trial with counts as nothing paid. A paid
 *  invoice with a total above zero counts as paid even when its
 *  `amount_paid` is 0 (settled from the customer's credit balance or out of
 *  band). A list that does not fit one page counts as paid, so a paid year
 *  is never deleted. Throws on a Stripe failure. */
export async function neverPaid(stripe: StripeCall, sub: Record<string, unknown>): Promise<boolean> {
  if (!FAILING.has(String(sub.status)) || typeof sub.id !== "string") return false;
  const list = await stripe("GET", "invoices", { subscription: sub.id, status: "paid", limit: 100 });
  if (list.has_more === true) return false;
  const invoices = Array.isArray(list.data) ? (list.data as Record<string, unknown>[]) : [];
  return !invoices.some((inv) => Number(inv.amount_paid ?? 0) > 0 || Number(inv.total ?? 0) > 0);
}

/** Cancels a never-paid subscription at Stripe now, so no retry of its
 *  unpaid invoice can charge the card (no invoice, no proration), then the
 *  row from Stripe's answer (→ canceled). Nothing was received, so nothing
 *  is refunded. Throws on a Stripe or database failure. */
export async function cancelUnpaid(
  deps: Pick<RenewalDeps, "store" | "livemode">,
  stripe: StripeCall,
  row: SubscriptionRow,
): Promise<string> {
  const path = `subscriptions/${encodeURIComponent(row.stripe_subscription_id!)}`;
  let sub: Record<string, unknown>;
  try {
    sub = await stripe("DELETE", path, { invoice_now: false, prorate: false }, { idempotencyKey: `premier-unpaid-cancel-${row.id}` });
  } catch (err) {
    // Already cancelled at Stripe: read it back and write what it says.
    if (!(err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429)) throw err;
    sub = await stripe("GET", path);
    if (stateOf(sub, { adopt: false, livemode: deps.livemode }).status !== "canceled") throw err;
  }
  const state = stateOf(sub, { adopt: false, livemode: deps.livemode });
  await deps.store.sync(row.id, state);
  await keepOtherCollection(stripe, sub, row);
  return state.status;
}

/** Stripe's cancel stops collection of every finalized invoice of the
 *  customer (MESITA-6495): the same user's other places' renewals get theirs
 *  back. The cancel already stands, so a failure here is logged, never
 *  thrown: the row is synced and the answer is the cancel's. */
export async function keepOtherCollection(stripe: StripeCall, sub: Record<string, unknown>, row: SubscriptionRow): Promise<void> {
  try {
    const resumed = await resumeOtherCollection(stripe, sub.customer, row.stripe_subscription_id);
    if (resumed.length) console.log("[premier-renewal] collection_resumed", JSON.stringify({ row_id: row.id, invoices: resumed }));
  } catch (err) {
    console.error("[premier-renewal] collection_resume_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
  }
}

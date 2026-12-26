// Cancelling one subscription never stops the collection of another
// (MESITA-6495). Stripe's cancel endpoint (DELETE /v1/subscriptions/{id})
// stops automatic collection of ALL finalized invoices of the customer, not
// just that subscription's, and has no parameter to scope it.
//
// The one caller is the guest plan (MESITA-6498): every Mesita One cancel in
// `_shared/consumers/guest-plan.ts` (endSubscription) is followed by
// resumeOtherCollection. Each open invoice of the same customer that belongs
// to ANOTHER subscription still being collected (active, past_due or
// trialing) and whose automatic collection is off gets it back
// (auto_advance=true). Invoices of the cancelled subscription, of an ended or
// `unpaid` subscription, and invoices with no subscription are left as they
// are.
//
// Premier is not among them: a place has no subscription and no invoice from
// Mesita (MESITA-5423, boost.ts), each purchase is one Checkout payment. The
// file lives in premier/ and its idempotency key starts `premier-` because
// Premier's yearly subscriptions were what it first protected.
//
// decision: resume, never skip the cancel. Nothing in Mesita turns
// auto_advance off on purpose, so an open invoice of a live subscription with
// it off was stopped by a cancel. Reversible: drop this call.

import type { StripeCall } from "../integrations/stripe/stripe.ts";

type Obj = Record<string, unknown>;

/** Subscription statuses whose open invoices Stripe should keep collecting. */
const COLLECTING = new Set(["active", "past_due", "trialing"]);

function idOf(v: unknown): string | null {
  if (typeof v === "string" && v) return v;
  if (v && typeof v === "object" && typeof (v as Obj).id === "string") return (v as Obj).id as string;
  return null;
}

/** invoice.parent.subscription_details.subscription (invoice.subscription on
 *  older API versions). */
function subscriptionOf(invoice: Obj): string | null {
  const details = ((invoice.parent as Obj | undefined)?.subscription_details ?? null) as Obj | null;
  return idOf(details?.subscription) ?? idOf(invoice.subscription);
}

/** After `canceledSubId` was cancelled at Stripe: turns automatic collection
 *  back on for the customer's other live subscriptions' open invoices.
 *  Answers the invoice ids resumed. A customer whose lists run past one page
 *  is read one page deep (one user, a handful of places). Throws on a Stripe
 *  failure; the caller decides whether that fails its own answer. */
export async function resumeOtherCollection(stripe: StripeCall, customer: unknown, canceledSubId: string | null): Promise<string[]> {
  const customerId = idOf(customer);
  if (!customerId) return [];
  const open = await stripe("GET", "invoices", { customer: customerId, status: "open", limit: 100 });
  const stopped = ((open.data ?? []) as Obj[]).filter((inv) => {
    const sub = subscriptionOf(inv);
    return inv.auto_advance === false && sub !== null && sub !== canceledSubId;
  });
  if (stopped.length === 0) return [];
  // No status: Stripe lists every subscription not canceled, so ended ones
  // never crowd the live ones off the page.
  const subs = await stripe("GET", "subscriptions", { customer: customerId, limit: 100 });
  const live = new Set(((subs.data ?? []) as Obj[]).filter((s) => COLLECTING.has(String(s.status))).map((s) => idOf(s.id)));
  const resumed: string[] = [];
  for (const inv of stopped) {
    const id = idOf(inv.id);
    if (!id || !live.has(subscriptionOf(inv))) continue;
    await stripe("POST", `invoices/${encodeURIComponent(id)}`, { auto_advance: true }, {
      idempotencyKey: `premier-keep-collection-${id}-${canceledSubId ?? "none"}`,
    });
    resumed.push(id);
  }
  return resumed;
}

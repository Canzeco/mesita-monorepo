// Premier subscriptions: ending one now (MESITA-6463). Split from
// subscription-events.ts (MESITA-7048): a refund reaching the Premier line or
// any dispute ends the subscription; one of the Pro → Max charge only is
// recorded (MESITA-6481).

import { isStripeGone, stripeObjectId } from "../integrations/stripe/stripe.ts";
import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { resumeOtherCollection } from "./keep-collection.ts";
import { rowOf, type SubDeps } from "./subscription-apply.ts";
import { invoiceOfPayment, isPremierMeta, isUpgradeInvoice, metaOf, noted, type Obj, ok, premierCentsOf, stateOf } from "./subscription-state.ts";

// ── Ending a subscription now (a full refund, a dispute) ───────────────────

/** The row ends first (the tier drops at once), then the subscription at
 *  Stripe; a Stripe failure throws, so the event is delivered again and the
 *  row, already canceled, stays so. */
async function endNow(deps: SubDeps, eventId: string, sub: Obj, why: "refunded" | "disputed", detail: Obj): Promise<EventAnswer> {
  const subId = stripeObjectId(sub.id);
  const row = await rowOf(deps.subs, sub);
  if (!row) return noted("unknown_row", { subscription_id: subId, ...detail });
  if (row.livemode !== deps.livemode) return { status: 200, body: { ok: true, ignored: "livemode" } };
  const res = await deps.subs.sync(row.id, stateOf(sub, { adopt: false, livemode: deps.livemode, status: "canceled" }));
  if (res.outcome === "metadata_mismatch" || res.outcome === "subscription_mismatch") {
    return noted(res.outcome, { row_id: row.id, subscription_id: subId, ...detail });
  }
  if (subId && sub.status !== "canceled" && sub.status !== "incomplete_expired") {
    try {
      await deps.stripe("DELETE", `subscriptions/${encodeURIComponent(subId)}`, undefined, { idempotencyKey: `premier-end-${subId}-${eventId}` });
    } catch (err) {
      if (!isStripeGone(err)) throw err;
    }
  }
  // The cancel stopped every invoice of the customer (MESITA-6495); run on a
  // redelivery too, when the subscription already reads canceled. A failure
  // throws: the event answers 5xx and Stripe delivers it again.
  if (subId) await resumeOtherCollection(deps.stripe, sub.customer, subId);
  console[why === "disputed" ? "error" : "log"](
    `[premier-subscription] ${why}`,
    JSON.stringify({ event_id: eventId, row_id: row.id, place_id: row.place_id, subscription_id: subId, from: res.from ?? res.status ?? null, ...detail }),
  );
  return ok({ row_id: row.id, outcome: "canceled", why, from: res.from ?? res.status ?? null });
}

/** A refund or dispute of the Pro → Max charge only (MESITA-6481): the paid
 *  Pro year is not ended and nothing changes at Stripe or on the row. It is
 *  recorded on the event row (error_code upgrade_refund_kept or
 *  upgrade_dispute_kept) for an operator, who can override the tier
 *  (admin-premier-ops). */
function upgradeChargeKept(eventId: string, subscriptionId: string, why: "refunded" | "disputed", detail: Obj): EventAnswer {
  const code = why === "refunded" ? "upgrade_refund_kept" : "upgrade_dispute_kept";
  return noted(code, { event_id: eventId, subscription_id: subscriptionId, ...detail }, { subscription_id: subscriptionId });
}

/** charge.refunded on a Premier invoice: a refund reaching the Premier line
 *  ends the subscription; a smaller one (the add's own part of a combined
 *  add, Admin › Pricing's place_create_cents) is logged and changes
 *  nothing. Neither hides or removes the place. null: the charge is not a
 *  Premier subscription's. */
export async function premierChargeRefunded(deps: SubDeps, eventId: string, chargeId: string, pi: string): Promise<EventAnswer | null> {
  const found = await invoiceOfPayment(deps.stripe, pi);
  if (!found) return null;
  const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(found.subscriptionId)}`);
  if (!isPremierMeta(metaOf(sub))) return null;
  const charge = await deps.stripe("GET", `charges/${encodeURIComponent(chargeId)}`);
  const refunded = Number(charge.amount_refunded ?? 0);
  const premier = premierCentsOf(found.invoice);
  const detail = { charge_id: chargeId, invoice_id: stripeObjectId(found.invoice.id), amount_refunded: refunded, premier_cents: premier };
  if (isUpgradeInvoice(found.invoice)) return upgradeChargeKept(eventId, found.subscriptionId, "refunded", detail);
  if (refunded < premier) {
    console.log("[premier-subscription] partial_refund_kept", JSON.stringify({ event_id: eventId, subscription_id: found.subscriptionId, ...detail }));
    return ok({ subscription_id: found.subscriptionId, outcome: "partial_refund_kept", ...detail });
  }
  return await endNow(deps, eventId, sub, "refunded", detail);
}

/** charge.dispute.created on a Premier invoice: the subscription ends now.
 *  null: not a Premier subscription's charge. */
export async function premierDisputeCreated(deps: SubDeps, eventId: string, disputeId: string | null, pi: string): Promise<EventAnswer | null> {
  const found = await invoiceOfPayment(deps.stripe, pi);
  if (!found) return null;
  const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(found.subscriptionId)}`);
  if (!isPremierMeta(metaOf(sub))) return null;
  const detail = { dispute_id: disputeId, invoice_id: stripeObjectId(found.invoice.id) };
  if (isUpgradeInvoice(found.invoice)) return upgradeChargeKept(eventId, found.subscriptionId, "disputed", detail);
  return await endNow(deps, eventId, sub, "disputed", detail);
}

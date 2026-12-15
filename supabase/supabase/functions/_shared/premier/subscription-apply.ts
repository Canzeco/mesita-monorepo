// Premier subscriptions: one subscription, rewritten (MESITA-6463). Split
// from subscription-events.ts (MESITA-7048): applySubscription hands the
// state read back to premier_subscription_sync and does what its answer asks
// (a duplicate refunded, a take-over's other rows ended, renewal after
// Pro → Max, the notices).

import { isStripeGone, type StripeCall, StripeError, stripeObjectId } from "../integrations/stripe/stripe.ts";
import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { isUuid } from "../places/place-id.ts";
import type { StripeState, SubscriptionEventStore, SubscriptionRow, SyncResult } from "./premier-subscriptions.ts";
import { PREMIER_SUBSCRIPTION_KIND, RENEWAL_BEFORE_UPGRADE } from "./subscription-checkout.ts";
import { resumeOtherCollection } from "./keep-collection.ts";
import { premierNoticeOf, type PremierNoticeSender, PREMIER_ENDED_KIND, type PremierTakeOverSender } from "./subscription-notices.ts";
import { metaOf, mismatch, noted, type Obj, ok, stateOf } from "./subscription-state.ts";

export type SubDeps = {
  subs: SubscriptionEventStore;
  stripe: StripeCall;
  livemode: boolean;
  nowMs: number;
  /** Tells the payer and the owner of a failed renewal (MESITA-6472);
   *  absent, nobody is told. */
  notices?: PremierNoticeSender;
  /** Offers the owner a guest's ended subscription (MESITA-6479); absent,
   *  nobody is offered. */
  takeOver?: PremierTakeOverSender;
};

// ── One subscription, rewritten ────────────────────────────────────────────

/** The row a subscription belongs to: by its id, else by the reservation the
 *  Checkout wrote in its metadata. */
export async function rowOf(subs: SubscriptionEventStore, sub: Obj): Promise<SubscriptionRow | null> {
  const id = stripeObjectId(sub.id);
  const byId = id ? await subs.bySubscription(id) : null;
  if (byId) return byId;
  const reservation = metaOf(sub).reservation_id;
  return isUuid(reservation) ? await subs.byId(reservation) : null;
}

/** Hands the subscription's state to premier_subscription_sync and does what
 *  its answer asks: refund a duplicate, close a reservation's Checkout that
 *  stood in the way, turn renewal back on after Pro → Max when it was on
 *  before the upgrade and no take-over is scheduled. */
export async function applySubscription(
  deps: SubDeps,
  eventId: string,
  sub: Obj,
  opts: { sessionId?: string | null; row?: SubscriptionRow | null } = {},
): Promise<EventAnswer> {
  const meta = metaOf(sub);
  const row = opts.row !== undefined && opts.row !== null ? opts.row : await rowOf(deps.subs, sub);
  const reservation = isUuid(meta.reservation_id) ? meta.reservation_id : null;
  const rowId = row?.id ?? reservation;
  const subId = stripeObjectId(sub.id);
  if (!rowId) return noted("unknown_row", { subscription_id: subId });
  if (row && row.livemode !== deps.livemode) return { status: 200, body: { ok: true, ignored: "livemode" } };
  if (row && mismatch(row, meta)) {
    return noted("metadata_mismatch", {
      row_id: row.id,
      row_place_id: row.place_id,
      row_payer_id: row.payer_id,
      meta_place_id: meta.place_id ?? null,
      meta_payer_id: meta.payer_id ?? null,
    });
  }

  const state = stateOf(sub, { sessionId: opts.sessionId ?? null, adopt: !row, livemode: deps.livemode });

  // An owner's take-over goes live (MESITA-6601): the sync below retires the
  // place's other live rows in the database. Their subscriptions end at
  // Stripe first, so nothing keeps billing a row the database calls
  // canceled; the take-over's own payer row (take_over_of) is left to run
  // out, its renewal already off. Before the sync, so a Stripe failure
  // (thrown, the event delivered again) finds the take-over still scheduled
  // and does it again under the same keys.
  if (
    row && (row.status === "scheduled" || row.status === "pending_scheduled") &&
    (state.status === "active" || state.status === "past_due") &&
    (!row.stripe_subscription_id || !subId || row.stripe_subscription_id === subId)
  ) {
    await retireOthersAtStripe(deps, row, isUuid(meta.take_over_of) ? meta.take_over_of : null);
  }

  let res: SyncResult = await deps.subs.sync(rowId, state);

  if (res.outcome === "duplicate") return await refundDuplicate(deps, eventId, sub, rowId, state, res);
  if (res.outcome === "unknown_row") return noted("unknown_row", { row_id: rowId, subscription_id: subId });
  if (res.outcome === "metadata_mismatch") {
    return noted("metadata_mismatch", { row_id: rowId, row_place_id: res.row_place_id, row_payer_id: res.row_payer_id, meta_place_id: state.place_id, meta_payer_id: state.payer_id });
  }
  if (res.outcome === "subscription_mismatch") {
    return noted("subscription_mismatch", { row_id: rowId, row_subscription_id: res.row_subscription_id, subscription_id: subId });
  }
  if (res.outcome === "terminal") {
    // A row canceled before this delivery: the end is told if it was not yet
    // (the notice's key makes a second telling write nothing).
    await tell(deps, rowId, sub, PREMIER_ENDED_KIND);
    if (res.status === "canceled") await offerOwner(deps, rowId);
    return ok({ row_id: rowId, outcome: "unchanged", status: res.status });
  }

  if (res.released_session_id) await expireSession(deps.stripe, res.released_session_id);

  // An owner's take-over (MESITA-6468) landed: the payer's subscription must
  // not renew under it. The door turned it off before the Checkout opened;
  // this makes sure, so two subscriptions never bill the same year.
  if (res.to === "scheduled" && isUuid(meta.take_over_of) && meta.take_over_of !== rowId) {
    await payerRenewalOff(deps, meta.take_over_of, row?.place_id ?? state.place_id);
  }

  // Pro → Max went through (MESITA-6481): a pending update cannot carry
  // cancel_at_period_end, so a renewal the upgrade turned off is turned back
  // on by a second update. Only when upgradeToMax wrote that renewal was on
  // before it (RENEWAL_BEFORE_UPGRADE = "on"): a payer who had turned it off
  // is never charged a Max year they declined. Never while the place holds an
  // owner's take-over, so two subscriptions never bill the same year.
  if (res.tier_from === 1 && res.tier_to === 2 && sub.cancel_at_period_end === true && subId && (res.to === "active" || res.to === "past_due")) {
    const placeId = row?.place_id ?? state.place_id;
    const before = meta[RENEWAL_BEFORE_UPGRADE] === "on";
    const takeOver = !placeId || !deps.subs.hasTakeOver || await deps.subs.hasTakeOver(placeId);
    if (before && !takeOver) {
      const renewed = await deps.stripe("POST", `subscriptions/${encodeURIComponent(subId)}`, { cancel_at_period_end: false }, {
        idempotencyKey: `premier-max-renew-${subId}-${eventId}`,
      });
      res = await deps.subs.sync(rowId, stateOf(renewed, { sessionId: opts.sessionId ?? null, adopt: false, livemode: deps.livemode }));
      console.log("[premier-subscription] max_renewal_on", JSON.stringify({ row_id: rowId, subscription_id: subId }));
    } else {
      console.log("[premier-subscription] max_renewal_kept_off", JSON.stringify({ row_id: rowId, subscription_id: subId, renewal_before: meta[RENEWAL_BEFORE_UPGRADE] ?? null, take_over: takeOver }));
    }
  }

  await tell(deps, rowId, sub);
  if (res.to === "canceled") await offerOwner(deps, rowId);

  return ok({ row_id: rowId, outcome: res.to, from: res.from ?? null, tier: res.tier_to ?? null, ...(res.adopted ? { adopted: true } : {}) });
}

/** A failed renewal or its end, told once (subscription-notices.ts), after
 *  the row is written. A notice that cannot be written throws, so Stripe
 *  delivers the event again; the row's rewrite is the same the second time.
 *  `only` limits it to one kind. */
async function tell(deps: SubDeps, rowId: string, sub: Obj, only?: string): Promise<void> {
  if (!deps.notices) return;
  const notice = premierNoticeOf(rowId, sub);
  if (!notice || (only && notice.kind !== only)) return;
  await deps.notices(notice);
}

/** A guest's subscription ended (MESITA-6479): the owner is offered the
 *  place once, when it has a live owner who is not the payer and no
 *  take-over (premier_take_over_notice decides). A canceled row only; a
 *  failure throws, so Stripe delivers the event again. */
async function offerOwner(deps: SubDeps, rowId: string): Promise<void> {
  if (!deps.takeOver) return;
  await deps.takeOver(rowId);
}

/** The payer's row an owner's take-over names: renewal off at Stripe, then
 *  the row from Stripe's answer. Only a live row of the same place; a Stripe
 *  failure throws, so the event is delivered again. */
async function payerRenewalOff(deps: SubDeps, payerRowId: string, placeId: string | null): Promise<void> {
  const payer = await deps.subs.byId(payerRowId);
  if (!payer || payer.place_id !== placeId || !payer.stripe_subscription_id) return;
  if ((payer.status !== "active" && payer.status !== "past_due") || payer.cancel_at_period_end) return;
  let sub: Obj;
  try {
    sub = await deps.stripe("POST", `subscriptions/${encodeURIComponent(payer.stripe_subscription_id)}`, { cancel_at_period_end: true }, {
      idempotencyKey: `premier-take-over-${payer.id}`,
    });
  } catch (err) {
    if (isStripeGone(err)) return;
    throw err;
  }
  await deps.subs.sync(payer.id, stateOf(sub, { adopt: false, livemode: deps.livemode }));
  console.log("[premier-subscription] take_over_payer_renewal_off", JSON.stringify({ row_id: payer.id }));
}

/** The place's live rows other than the take-over and its payer row, ended
 *  at Stripe now (MESITA-6601), unless their renewal is already off: the cancel, then the customer's other
 *  invoices kept collecting (MESITA-6495). One already ended or gone at
 *  Stripe is skipped; any other failure throws, so the event is delivered
 *  again. Writes no row: premier_subscription_sync retires them. */
async function retireOthersAtStripe(deps: SubDeps, takeOver: SubscriptionRow, payerRowId: string | null): Promise<void> {
  if (!deps.subs.liveRowsOf) return;
  const live = await deps.subs.liveRowsOf(takeOver.place_id);
  for (const other of live) {
    const otherSub = other.stripe_subscription_id;
    if (other.id === takeOver.id || other.id === payerRowId || !otherSub || other.livemode !== deps.livemode) continue;
    // Renewal already off: it bills nothing more and runs out on its own.
    if (other.cancel_at_period_end) continue;
    const path = `subscriptions/${encodeURIComponent(otherSub)}`;
    let sub: Obj;
    try {
      sub = await deps.stripe("GET", path);
      if (sub.status !== "canceled" && sub.status !== "incomplete_expired") {
        sub = await deps.stripe("DELETE", path, { invoice_now: false, prorate: false }, { idempotencyKey: `premier-take-over-retire-${other.id}` });
      }
    } catch (err) {
      if (isStripeGone(err)) continue;
      throw err;
    }
    await resumeOtherCollection(deps.stripe, sub.customer, otherSub);
    console.log("[premier-subscription] take_over_retired_at_stripe", JSON.stringify({ row_id: other.id, take_over_id: takeOver.id, subscription_id: otherSub }));
  }
}

/** Closes a Checkout nobody should pay any more; a failure is logged (a
 *  payment there would be refunded as a duplicate). */
async function expireSession(stripe: StripeCall, sessionId: string): Promise<void> {
  try {
    await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
  } catch (err) {
    console.error("[premier-subscription] expire_failed", JSON.stringify({ session_id: sessionId, error: String(err) }));
  }
}

// ── A second payment for a place already live ──────────────────────────────

/** The PaymentIntent that paid an invoice (invoice_payments; the legacy
 *  invoice.payment_intent before it). */
async function paymentIntentOfInvoice(stripe: StripeCall, invoiceId: string): Promise<string | null> {
  const list = await stripe("GET", "invoice_payments", { invoice: invoiceId, limit: 10 });
  for (const p of (list.data ?? []) as Obj[]) {
    const payment = (p.payment ?? {}) as Obj;
    const pi = stripeObjectId(payment.payment_intent);
    if (pi && (p.status === undefined || p.status === "paid")) return pi;
  }
  const invoice = await stripe("GET", `invoices/${encodeURIComponent(invoiceId)}`);
  return stripeObjectId(invoice.payment_intent);
}

/** Refund in full (Idempotency-Key = the event id), end the subscription at
 *  Stripe, then write refunded_duplicate with the refund id. A failure
 *  throws: the event answers 5xx and Stripe delivers it again, and the same
 *  key returns the same refund. */
async function refundDuplicate(
  deps: SubDeps,
  eventId: string,
  sub: Obj,
  rowId: string,
  state: StripeState,
  res: SyncResult,
): Promise<EventAnswer> {
  const subId = stripeObjectId(sub.id);
  const invoiceId = stripeObjectId(sub.latest_invoice);
  const pi = invoiceId ? await paymentIntentOfInvoice(deps.stripe, invoiceId) : null;
  let refundId: string | null = null;
  if (pi) {
    try {
      const refund = await deps.stripe("POST", "refunds", {
        payment_intent: pi,
        reason: "duplicate",
        metadata: { mesita_kind: PREMIER_SUBSCRIPTION_KIND, reservation_id: rowId },
      }, { idempotencyKey: eventId });
      refundId = stripeObjectId(refund.id);
    } catch (err) {
      // Another delivery refunded it first: its refund is the one to store.
      if (!(err instanceof StripeError && err.code === "charge_already_refunded")) throw err;
      const list = await deps.stripe("GET", "refunds", { payment_intent: pi, limit: 1 });
      refundId = stripeObjectId(((list.data ?? []) as Obj[])[0]?.id);
    }
  }
  if (subId && sub.status !== "canceled") {
    try {
      await deps.stripe("DELETE", `subscriptions/${encodeURIComponent(subId)}`);
    } catch (err) {
      if (!isStripeGone(err)) throw err;
    }
  }
  // The cancel stopped every invoice of the customer (MESITA-6495); run on a
  // redelivery too, when the subscription already reads canceled. A failure
  // throws: the event answers 5xx and Stripe delivers it again.
  if (subId) await resumeOtherCollection(deps.stripe, sub.customer, subId);
  const marked = await deps.subs.markDuplicate(rowId, refundId, { ...state, status: "canceled" });
  return noted("refunded_duplicate", { row_id: rowId, other_id: res.other_id ?? null, place_id: res.place_id ?? null, subscription_id: subId, refund_id: refundId }, {
    row_id: rowId,
    refund_id: refundId,
    marked: marked.outcome,
  });
}

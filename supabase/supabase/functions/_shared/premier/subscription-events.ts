// Premier subscriptions: what Stripe's events mean (MESITA-6463, pricing plan
// step 2, part 3 of 5). platform-events.ts dispatches every event of
// mesita_kind `premier_subscription` here, behind its replay guard
// (stripe_platform_events); cron-premier-sync runs settleDueReservations as
// the net; consumer-account-delete runs turnOffPayerRenewals.
//
// One rule for every event: the payload only NAMES the subscription. Its
// state is read back from Stripe and handed whole to
// premier_subscription_sync (premier-subscriptions.ts, the one writer), which
// locks the row FOR UPDATE and rewrites it. Events in any order, delivered
// any number of times, land the same row.
//
//   checkout.session.completed   the reservation → active (scheduled for an
//                                owner's take-over); a second live row for the
//                                place → refunded in full, refunded_duplicate
//   checkout.session.expired     the reservation is deleted
//   customer.subscription.*      rewrite status, tier, period, renewal
//   invoice.paid · .payment_failed   the same, read through the invoice's
//                                parent.subscription_details
//   charge.refunded              a refund reaching the Premier line ends the
//                                subscription now; a smaller one changes nothing
//   charge.dispute.created       any dispute ends it now
//   (either, on the Pro → Max proration invoice, billing_reason
//   subscription_update: recorded only, the paid Pro year never ends;
//   MESITA-6481)
//
// A failed renewal (MESITA-6472): Stripe's past_due keeps the tier while it
// retries; its cancel after the last retry drops it. Each is told once to
// the payer (push + Me › Notifications) and to an owner who is not the payer
// (the Mesita email outbox), by subscription-notices.ts, after the row is
// written.
//
// A guest's subscription that ends on a claimed place with no take-over
// scheduled (MESITA-6479, too little time left for one, or none asked for):
// the owner is offered the place once (Me › Notifications + push), by
// subscription-notices.ts, after the row is written. The place stays
// Standard until the owner subscribes through the normal Checkout.
//
// An owner's take-over (MESITA-6468, renewal-control.ts) lands as
// `scheduled`; its Checkout names the payer's row (take_over_of), whose
// renewal is made sure to be off at Stripe, so the year is never billed
// twice. When it turns active, premier_subscription_sync retires the payer's
// row first, whichever event comes first.
//
// The charge of a subscription invoice carries no metadata, and on this
// account's API version neither charge.invoice nor invoice.subscription
// exists: the charge's PaymentIntent → invoice_payments → the invoice →
// invoice.parent.subscription_details.subscription.
//
// Our reservation row decides place and payer; the metadata only
// cross-checks (a disagreement is 200 metadata_mismatch, nothing written).
// Answers that are a 200 but not a clean success carry error_code and
// error_detail (ids only), which handlePlatformEvent stores on the event row.

import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import type { EventAnswer } from "../wallet/connect-events.ts";
import { isUuid } from "../places/place-id.ts";
import type { StripeState, SubscriptionEventStore, SubscriptionRow, SyncResult } from "./premier-subscriptions.ts";
import { PREMIER_SUBSCRIPTION_KIND, RENEWAL_BEFORE_UPGRADE } from "./subscription-checkout.ts";
import { resumeOtherCollection } from "./keep-collection.ts";
import { premierNoticeOf, type PremierNoticeSender, PREMIER_ENDED_KIND, type PremierTakeOverSender } from "./subscription-notices.ts";

/** A reservation past its Checkout's expiry by this much is the cron's. */
export const SETTLE_GRACE_MS = 5 * 60 * 1000;
/** An `unknown` row this old is reconciled by the cron. */
export const UNKNOWN_AFTER_MS = 2 * 60 * 1000;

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

type Obj = Record<string, unknown>;

// ── Reading Stripe's shapes ────────────────────────────────────────────────

export function idOfField(v: unknown): string | null {
  if (typeof v === "string") return v || null;
  if (v && typeof v === "object") return String((v as { id?: unknown }).id ?? "") || null;
  return null;
}

function metaOf(obj: unknown): Obj {
  return ((obj as Obj | null | undefined)?.metadata ?? {}) as Obj;
}

export function isPremierMeta(meta: Obj): boolean {
  return meta.mesita_kind === PREMIER_SUBSCRIPTION_KIND;
}

const PRODUCT_TIER: Record<string, 1 | 2> = { mesita_premier_pro: 1, mesita_premier_max: 2 };
const LOOKUP_TIER: Record<string, 1 | 2> = { mesita_premier_pro_year: 1, mesita_premier_max_year: 2 };

function firstItem(sub: Obj): Obj | null {
  const data = ((sub.items as { data?: unknown[] } | undefined)?.data ?? []) as Obj[];
  return data[0] ?? null;
}

/** The tier the subscription charges now: its item's catalog Product (or
 *  Price lookup_key); a line made inline (no catalog Price yet) falls back to
 *  the tier the Checkout wrote in metadata. A Pro → Max still pending payment
 *  has not changed the item, so it still reads Pro. */
export function tierOfSubscription(sub: Obj): 1 | 2 | null {
  const price = (firstItem(sub)?.price ?? null) as Obj | null;
  const product = idOfField(price?.product);
  if (product && PRODUCT_TIER[product]) return PRODUCT_TIER[product];
  const lookup = typeof price?.lookup_key === "string" ? price.lookup_key : "";
  if (LOOKUP_TIER[lookup]) return LOOKUP_TIER[lookup];
  const t = Number(metaOf(sub).tier);
  return t === 1 || t === 2 ? t : null;
}

/** Stripe's status → ours. `trialing` is an owner's take-over that has not
 *  started billing (scheduled); `unpaid` holds the tier like past_due (Stripe
 *  dunning is set to cancel, so it should not happen); `incomplete` is none
 *  of ours yet. */
export function statusOf(stripeStatus: unknown): StripeState["status"] {
  switch (stripeStatus) {
    case "active":
      return "active";
    case "trialing":
      return "scheduled";
    case "past_due":
    case "unpaid":
      return "past_due";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    default:
      return "keep";
  }
}

function isoOf(sec: unknown): string | null {
  return typeof sec === "number" && Number.isFinite(sec) ? new Date(sec * 1000).toISOString() : null;
}

/** What premier_subscription_sync takes, from a subscription read back. The
 *  period lives on the item on this API version (items[].current_period_end),
 *  on the subscription before it. */
export function stateOf(sub: Obj, opts: { sessionId?: string | null; adopt: boolean; livemode: boolean; status?: StripeState["status"] }): StripeState {
  const meta = metaOf(sub);
  const item = firstItem(sub);
  const status = opts.status ?? statusOf(sub.status);
  const starts = sub.status === "trialing" ? isoOf(sub.trial_end) : isoOf(item?.current_period_start ?? sub.current_period_start);
  return {
    subscription_id: idOfField(sub.id),
    session_id: opts.sessionId ?? null,
    status,
    tier: tierOfSubscription(sub),
    starts_at: starts,
    current_period_end: isoOf(item?.current_period_end ?? sub.current_period_end),
    cancel_at_period_end: sub.cancel_at_period_end === true,
    place_id: isUuid(meta.place_id) ? meta.place_id : null,
    payer_id: isUuid(meta.payer_id) ? meta.payer_id : null,
    livemode: opts.livemode,
    adopt: opts.adopt,
  };
}

/** The metadata names another place or payer than our row. */
function mismatch(row: SubscriptionRow, meta: Obj): boolean {
  const place = typeof meta.place_id === "string" && meta.place_id ? meta.place_id : null;
  const payer = typeof meta.payer_id === "string" && meta.payer_id ? meta.payer_id : null;
  return (place !== null && place !== row.place_id) || (payer !== null && row.payer_id !== null && payer !== row.payer_id);
}

// ── Answers ────────────────────────────────────────────────────────────────

function ok(body: Obj): EventAnswer {
  return { status: 200, body: { ok: true, kind: PREMIER_SUBSCRIPTION_KIND, ...body } };
}

/** A 200 the receiver records on the event row (error_code, error_detail). */
function noted(code: string, detail: Obj, extra: Obj = {}): EventAnswer {
  console.error(`[premier-subscription] ${code}`, JSON.stringify(detail));
  return ok({ outcome: code, error_code: code, error_detail: JSON.stringify(detail).slice(0, 1000), ...extra });
}

function isGone(err: unknown): boolean {
  return err instanceof StripeError && (err.httpStatus === 404 || err.code === "resource_missing");
}

// ── One subscription, rewritten ────────────────────────────────────────────

/** The row a subscription belongs to: by its id, else by the reservation the
 *  Checkout wrote in its metadata. */
async function rowOf(subs: SubscriptionEventStore, sub: Obj): Promise<SubscriptionRow | null> {
  const id = idOfField(sub.id);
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
  const subId = idOfField(sub.id);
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
    if (isGone(err)) return;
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
      if (isGone(err)) continue;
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
    const pi = idOfField(payment.payment_intent);
    if (pi && (p.status === undefined || p.status === "paid")) return pi;
  }
  const invoice = await stripe("GET", `invoices/${encodeURIComponent(invoiceId)}`);
  return idOfField(invoice.payment_intent);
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
  const subId = idOfField(sub.id);
  const invoiceId = idOfField(sub.latest_invoice);
  const pi = invoiceId ? await paymentIntentOfInvoice(deps.stripe, invoiceId) : null;
  let refundId: string | null = null;
  if (pi) {
    try {
      const refund = await deps.stripe("POST", "refunds", {
        payment_intent: pi,
        reason: "duplicate",
        metadata: { mesita_kind: PREMIER_SUBSCRIPTION_KIND, reservation_id: rowId },
      }, { idempotencyKey: eventId });
      refundId = idOfField(refund.id);
    } catch (err) {
      // Another delivery refunded it first: its refund is the one to store.
      if (!(err instanceof StripeError && err.code === "charge_already_refunded")) throw err;
      const list = await deps.stripe("GET", "refunds", { payment_intent: pi, limit: 1 });
      refundId = idOfField(((list.data ?? []) as Obj[])[0]?.id);
    }
  }
  if (subId && sub.status !== "canceled") {
    try {
      await deps.stripe("DELETE", `subscriptions/${encodeURIComponent(subId)}`);
    } catch (err) {
      if (!isGone(err)) throw err;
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

// ── Ending a subscription now (a full refund, a dispute) ───────────────────

/** The row ends first (the tier drops at once), then the subscription at
 *  Stripe; a Stripe failure throws, so the event is delivered again and the
 *  row, already canceled, stays so. */
async function endNow(deps: SubDeps, eventId: string, sub: Obj, why: "refunded" | "disputed", detail: Obj): Promise<EventAnswer> {
  const subId = idOfField(sub.id);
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
      if (!isGone(err)) throw err;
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

/** A charge's invoice and subscription, read through invoice_payments (the
 *  charge carries neither on this API version). null: not an invoice's. */
export async function invoiceOfPayment(stripe: StripeCall, pi: string): Promise<{ invoice: Obj; subscriptionId: string } | null> {
  const list = await stripe("GET", "invoice_payments", { payment: { type: "payment_intent", payment_intent: pi }, limit: 1 });
  const invoiceId = idOfField(((list.data ?? []) as Obj[])[0]?.invoice);
  if (!invoiceId) return null;
  const invoice = await stripe("GET", `invoices/${encodeURIComponent(invoiceId)}`);
  const subscriptionId = subscriptionOfInvoice(invoice);
  return subscriptionId ? { invoice, subscriptionId } : null;
}

/** invoice.parent.subscription_details.subscription (invoice.subscription
 *  before this API version). */
export function subscriptionOfInvoice(invoice: Obj): string | null {
  const details = ((invoice.parent as Obj | undefined)?.subscription_details ?? null) as Obj | null;
  return idOfField(details?.subscription) ?? idOfField(invoice.subscription);
}

function subscriptionMetaOfInvoice(invoice: Obj): Obj {
  const details = ((invoice.parent as Obj | undefined)?.subscription_details ?? null) as Obj | null;
  return (details?.metadata ?? (invoice.subscription_details as Obj | undefined)?.metadata ?? {}) as Obj;
}

/** The Premier part of an invoice: its subscription lines (a combined add
 *  invoice also carries the one-time US$10 line, which is not Premier). */
export function premierCentsOf(invoice: Obj): number {
  const lines = ((invoice.lines as { data?: unknown[] } | undefined)?.data ?? []) as Obj[];
  let cents = 0;
  for (const line of lines) {
    const parentType = (line.parent as Obj | undefined)?.type;
    if (parentType === "subscription_item_details" || line.type === "subscription") cents += Number(line.amount ?? 0);
  }
  if (cents > 0) return cents;
  return Number(invoice.amount_paid ?? invoice.total ?? 0);
}

/** The Pro → Max proration invoice (upgradeToMax's always_invoice). */
export function isUpgradeInvoice(invoice: Obj): boolean {
  return invoice.billing_reason === "subscription_update";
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
 *  ends the subscription; a smaller one (the US$10 of a combined add) is
 *  logged and changes nothing. Neither hides or removes the place. null: the
 *  charge is not a Premier subscription's. */
export async function premierChargeRefunded(deps: SubDeps, eventId: string, chargeId: string, pi: string): Promise<EventAnswer | null> {
  const found = await invoiceOfPayment(deps.stripe, pi);
  if (!found) return null;
  const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(found.subscriptionId)}`);
  if (!isPremierMeta(metaOf(sub))) return null;
  const charge = await deps.stripe("GET", `charges/${encodeURIComponent(chargeId)}`);
  const refunded = Number(charge.amount_refunded ?? 0);
  const premier = premierCentsOf(found.invoice);
  const detail = { charge_id: chargeId, invoice_id: idOfField(found.invoice.id), amount_refunded: refunded, premier_cents: premier };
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
  const detail = { dispute_id: disputeId, invoice_id: idOfField(found.invoice.id) };
  if (isUpgradeInvoice(found.invoice)) return upgradeChargeKept(eventId, found.subscriptionId, "disputed", detail);
  return await endNow(deps, eventId, sub, "disputed", detail);
}

// ── The events ─────────────────────────────────────────────────────────────

/** checkout.session.completed · checkout.session.expired of a Premier
 *  Checkout. The session is read back; the payload only names it. */
export async function premierSessionEvent(deps: SubDeps, eventId: string, type: string, payload: Obj): Promise<EventAnswer> {
  const meta = metaOf(payload);
  const sessionId = idOfField(payload.id);
  if (!sessionId) return { status: 200, body: { ok: true, ignored: "not_mesita" } };
  const row = (isUuid(meta.reservation_id) ? await deps.subs.byId(meta.reservation_id) : null) ?? await deps.subs.bySession(sessionId);
  if (row && mismatch(row, meta)) {
    return noted("metadata_mismatch", {
      row_id: row.id,
      session_id: sessionId,
      row_place_id: row.place_id,
      row_payer_id: row.payer_id,
      meta_place_id: meta.place_id ?? null,
      meta_payer_id: meta.payer_id ?? null,
    });
  }
  if (row && row.livemode !== deps.livemode) return { status: 200, body: { ok: true, ignored: "livemode" } };

  if (type === "checkout.session.expired") {
    if (!row) return ok({ session_id: sessionId, outcome: "already_released" });
    const released = await deps.subs.expire(row.id, sessionId);
    return ok({ row_id: row.id, outcome: released ? "released" : "unchanged", status: row.status });
  }

  const session = await deps.stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`);
  if (session.status !== "complete") return ok({ session_id: sessionId, outcome: "not_complete" });
  const subId = idOfField(session.subscription);
  if (!subId) throw new Error(`session ${sessionId} is complete with no subscription`);
  const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(subId)}`);
  if (!row && !isUuid(metaOf(sub).reservation_id)) {
    // The subscription carries the Checkout's metadata; the session's
    // reservation names the row when the subscription's does not.
    (sub as Obj).metadata = { ...meta, ...metaOf(sub) };
  }
  return await applySubscription(deps, eventId, sub, { sessionId, row });
}

/** customer.subscription.updated · .deleted: the subscription read back. */
export async function premierSubscriptionEvent(deps: SubDeps, eventId: string, payload: Obj): Promise<EventAnswer | null> {
  if (!isPremierMeta(metaOf(payload))) return null;
  const subId = idOfField(payload.id);
  if (!subId) return null;
  const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(subId)}`);
  return await applySubscription(deps, eventId, sub);
}

/** invoice.paid · invoice.payment_failed: the invoice's subscription, read
 *  back. A renewal paid moves the period on (and past_due back to active); a
 *  failed one is Stripe's past_due, the tier kept. */
export async function premierInvoiceEvent(deps: SubDeps, eventId: string, payload: Obj): Promise<EventAnswer | null> {
  if (!isPremierMeta(subscriptionMetaOfInvoice(payload))) return null;
  const subId = subscriptionOfInvoice(payload);
  if (!subId) return null;
  const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(subId)}`);
  return await applySubscription(deps, eventId, sub);
}

// ── The cron net ───────────────────────────────────────────────────────────

/** The session a reservation opened, found among its payer's sessions by
 *  metadata.flow_id when the row holds no id (a create that timed out).
 *  admin-premier-ops reads it too (release_reservation, resync). */
export async function sessionOf(deps: SubDeps, row: SubscriptionRow): Promise<Obj | null> {
  if (row.stripe_checkout_session_id) {
    try {
      return await deps.stripe("GET", `checkout/sessions/${encodeURIComponent(row.stripe_checkout_session_id)}`);
    } catch (err) {
      if (isGone(err)) return null;
      throw err;
    }
  }
  const customer = row.payer_id ? await deps.subs.customerOf(row.payer_id, row.livemode) : null;
  if (!customer || !row.flow_id) return null;
  const list = await deps.stripe("GET", "checkout/sessions", { customer, limit: 20 });
  return ((list.data ?? []) as Obj[]).find((s) => metaOf(s).flow_id === row.flow_id) ?? null;
}

/** cron-premier-sync's net under the webhook: reservations past their
 *  Checkout's expires_at + 5 minutes, and `unknown` rows two minutes old, are
 *  settled from Stripe: a paid session lands as checkout.session.completed
 *  would, any other is closed and its row deleted. A lost
 *  checkout.session.expired frees the place within one run. */
export async function settleDueReservations(deps: SubDeps, limit: number): Promise<{ settled: number; released: number; failed: number }> {
  const counts = { settled: 0, released: 0, failed: 0 };
  const rows = await deps.subs.dueReservations(
    new Date(deps.nowMs - SETTLE_GRACE_MS).toISOString(),
    new Date(deps.nowMs - UNKNOWN_AFTER_MS).toISOString(),
    deps.livemode,
    limit,
  );
  for (const row of rows) {
    try {
      const session = await sessionOf(deps, row);
      if (session?.status === "complete" && idOfField(session.subscription)) {
        const sub = await deps.stripe("GET", `subscriptions/${encodeURIComponent(idOfField(session.subscription)!)}`);
        const answer = await applySubscription(deps, `cron-premier-sync-${row.id}`, sub, { sessionId: idOfField(session.id), row });
        if (answer.status === 200) counts.settled++;
        continue;
      }
      const expiresMs = typeof session?.expires_at === "number" ? session.expires_at * 1000 : 0;
      if (session?.status === "open") {
        if (expiresMs > deps.nowMs) continue; // an `unknown` row's Checkout still open: its payer may finish
        try {
          await deps.stripe("POST", `checkout/sessions/${encodeURIComponent(String(session.id))}/expire`);
        } catch {
          continue; // paid in the last second: the next run reads it complete
        }
      }
      if (await deps.subs.expire(row.id, idOfField(session?.id) ?? row.stripe_checkout_session_id)) counts.released++;
    } catch (err) {
      counts.failed++;
      console.error("[premier-subscription] settle_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
    }
  }
  return counts;
}

// ── A payer closes their account ───────────────────────────────────────────

export type RenewalsOff = { ok: true; turnedOff: number } | { ok: false; status: 500 | 503; code: string; error: string };

/** Before the account's tombstone: every Premier subscription the guest pays
 *  stops renewing (Stripe first, then the row); each paid year runs to its
 *  end, so the place keeps its tier until then. A Stripe that cannot be
 *  reached refuses the close, as Mesita One's cancel does. */
export async function turnOffPayerRenewals(
  subs: SubscriptionEventStore,
  stripeFor: (livemode: boolean) => StripeCall | null,
  payerId: string,
): Promise<RenewalsOff> {
  let rows: SubscriptionRow[];
  try {
    rows = await subs.renewingOf(payerId);
  } catch (err) {
    return { ok: false, status: 500, code: "premier_read", error: String(err) };
  }
  let turnedOff = 0;
  for (const row of rows) {
    if (row.stripe_subscription_id) {
      const stripe = stripeFor(row.livemode);
      if (!stripe) {
        return { ok: false, status: 503, code: "stripe_unavailable", error: "We couldn't turn off your Premier renewal right now, so your account is still open. Try again later." };
      }
      try {
        // The renewal the webhook reads after Pro → Max goes off with it
        // (MESITA-6488), as writeRenewal writes it: an upgrade paid after the
        // close never re-arms a closed account's card.
        await stripe("POST", `subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`, {
          cancel_at_period_end: true,
          metadata: { [RENEWAL_BEFORE_UPGRADE]: "off" },
        }, {
          idempotencyKey: `premier-payer-closed-v2-${row.id}`,
        });
      } catch (err) {
        if (!isGone(err)) {
          console.error("[premier-subscription] payer_renewal_off_failed", JSON.stringify({ row_id: row.id, error: String(err) }));
          return { ok: false, status: 503, code: "stripe_unavailable", error: "We couldn't turn off your Premier renewal right now, so your account is still open. Try again later." };
        }
      }
    }
    try {
      await subs.renewalOff(row.id);
    } catch (err) {
      return { ok: false, status: 500, code: "premier_write", error: String(err) };
    }
    turnedOff++;
  }
  return { ok: true, turnedOff };
}

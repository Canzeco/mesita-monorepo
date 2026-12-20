// The receiver's rules for Stripe events on Mesita's OWN account
// (MESITA-5672; Genesis Rule 5: the server decides money from Stripe
// webhooks). The Edge Function webhook-stripe-platform-event is the thin
// door; this module decides what an event means, so platform-events.test.ts
// runs it with an in-memory ledger and a fake Stripe. The Connect receiver
// (_shared/wallet/connect-events.ts) is the pattern, and the signature check
// is its verifyStripeSignature (wallet/connect-event-signature.ts), with this
// endpoint's own secret.
//
// Four payments are taken on Mesita's account, each named by
// metadata.mesita_kind on its Checkout session, PaymentIntent and charge:
//   place_create     a paid place add     (place_creation_payments)
//   premier_refill   an Upgrade pack      (premier_refill_purchases)
//   premier_subscription  the owner's yearly Premier (premier_subscriptions,
//                    MESITA-7478; its kind rides on the Session and the
//                    Subscription): its Checkout, invoice.paid,
//                    invoice.payment_failed and customer.subscription.updated
//                    | deleted only name the row, which is then read again
//                    from Stripe (premier-subscription.ts syncSubscription)
//   commerce_debt    a restaurant's debt  (commerce_debt_payments, MESITA-7128;
//                    platform-debt-events.ts, in the PAYMENTS universe)
//
//   checkout.session.completed · checkout.session.expired
//       the event only NAMES the row. The row then takes the same step the
//       guest's return poll takes (advanceForPoll; settleRefillPurchase),
//       which reads the session back from Stripe and classifies it as it
//       always did: the webhook adds no second rule and trusts no payload.
//   charge.refunded · charge.dispute.created
//       the row is stamped refunded (a full refund only) or disputed, and
//       logged. Days a pack wrote and a place a payment made stay. A
//       purchase paid with a partner code then takes its commission back
//       (MESITA-5786, partners/commission.ts): all of it for a full refund or
//       a dispute, 50% of the refunded part for a part refund.
//   charge.dispute.closed  (MESITA-5786)
//       a dispute Mesita won is logged for Pato with what was taken back of
//       its commission; nothing is sent again by itself.
//   application_fee.refunded  (MESITA-5839)
//       Mesita's fee on a voucher charge is an ApplicationFee on Mesita's
//       own account, so its events reach this endpoint, never the Connect
//       one. Whoever returned it (Mesita's refund, or a hand refund in the
//       dashboard), the purchase rows of the fee's charge take Stripe's
//       amount_refunded (wallet/fee.ts recordFeeReturned). It runs in the
//       PAYMENTS universe (PAYMENTS_STRIPE_MODE), not Premier's. A charge
//       Stripe refuses to show (any 4xx but 429: gone, another mode, an
//       account Mesita lost) is acknowledged and ignored (MESITA-5888), never
//       a 500 Stripe retries for days.
//   application_fee.created  (MESITA-5888)
//       the charge carried Mesita's fee. When Mesita pays Stripe's fee
//       (fee.ts FEE_PAYER), Stripe's number lives on this ApplicationFee's
//       balance transaction, which exists only once the fee does: the
//       purchase rows store it now (stripe-fee.ts recordStripeFee), not
//       when an admin first opens the ticket. Same universe, same 4xx rule.
//   the replay guard  (platform-event-once.ts)  stripe_platform_events: the
//       event id is inserted
//       before the work and marked processed after it; a duplicate id whose
//       work finished is a replay (200, ignored). On a 5xx the row stays
//       unprocessed with last_error, and the next delivery runs the work
//       again; so does a delivery after one that died part-way, once its
//       row is older than EVENT_STALE_MS. A fresh unprocessed row is a
//       delivery working now: 409, Stripe comes back (duplicateVerdict,
//       MESITA-5874). A row still unprocessed a day on is a finding of the
//       nightly money check (stripe_event_unfinished).
//   the answers       503 not_configured · 400 bad_signature | stale_event ·
//       200 {ok, ignored: livemode | unhandled | replay | not_mesita |
//       unknown_row | dispute_unmatched | fee_shape | unknown_account |
//       charge_unreadable | fee_unmatched | no_marked_row | no_rows} ·
//       200 {ok, kind, outcome} ·
//       409 replay_in_progress ·
//       500 settle_failed (Stripe retries; the two crons are the net)
//
// The dispatch is by event type, one handler each: a handler reads whatever
// its object carries, so an event with no mesita_kind (application_fee.
// refunded) is one more entry in HANDLERS.

import { type EventAnswer, isConnectEvent } from "../wallet/connect-event-shape.ts";
import { errorMessage } from "../core/errors.ts";
import { verifyStripeSignature } from "../wallet/connect-event-signature.ts";
import { advanceForPoll } from "../places/place-create-payment.ts";
import { settleRefillPurchase } from "./premier-purchase.ts";
import { failed, ignored, type PlatformDeps, type PlatformEvent } from "./platform-event-deps.ts";
import { oncePerPlatformEvent } from "./platform-event-once.ts";
import { metadataOf, targetOfSession } from "./platform-event-target.ts";
import { applicationFeeCreated, applicationFeeRefunded } from "./platform-fee-events.ts";
import { chargeRefunded, disputeClosed, disputeCreated } from "./platform-charge-events.ts";
import { debtEvent, debtPaymentOf } from "./platform-debt-events.ts";
import { stripeObjectId } from "../integrations/stripe/stripe.ts";
import { subscriptionRowOf, syncSubscription } from "./premier-subscription.ts";

// ── The door ───────────────────────────────────────────────────────────────

/** Everything before an event is trusted: the secret, the signature over the
 *  raw body, the JSON, the envelope. Nothing is read or written until all
 *  four pass; `run` is the first thing that touches the database. */
export async function receivePlatformEvent(
  input: { raw: string; signature: string | null; secret: string; nowSec: number },
  run: (event: PlatformEvent) => Promise<EventAnswer>,
): Promise<EventAnswer> {
  if (!input.secret) {
    console.error("[platform-events] not_configured");
    return { status: 503, body: { ok: false, code: "not_configured", error: "STRIPE_PLATFORM_WEBHOOK_SECRET is not set" } };
  }
  const verdict = await verifyStripeSignature(input.raw, input.signature, input.secret, input.nowSec);
  if (!verdict.ok) {
    console.error(`[platform-events] ${verdict.code}`);
    return {
      status: 400,
      body: { ok: false, code: verdict.code, error: verdict.code === "stale_event" ? "Signature older than 5 minutes" : "Bad signature" },
    };
  }
  let event: unknown;
  try {
    event = JSON.parse(input.raw);
  } catch {
    return { status: 400, body: { ok: false, error: "Invalid JSON" } };
  }
  if (!isConnectEvent(event)) return { status: 400, body: { ok: false, error: "Not a Stripe event" } };
  return await run(event);
}

// ── The event ──────────────────────────────────────────────────────────────

type Handler = (deps: PlatformDeps, event: PlatformEvent, tag: string) => Promise<EventAnswer>;

/** One handler per event type Mesita's endpoint subscribes to. */
const HANDLERS: Record<string, Handler> = {
  "checkout.session.completed": sessionEvent,
  "checkout.session.expired": sessionEvent,
  "charge.refunded": chargeRefunded,
  "charge.dispute.created": disputeCreated,
  "charge.dispute.closed": disputeClosed,
  "invoice.paid": subscriptionEvent,
  "invoice.payment_failed": subscriptionEvent,
  "customer.subscription.updated": subscriptionEvent,
  "customer.subscription.deleted": subscriptionEvent,
  "application_fee.refunded": applicationFeeRefunded,
  "application_fee.created": applicationFeeCreated,
};

/** The events of the payments universe: compared with deps.payments, not
 *  Premier's mode. */
const PAYMENTS_EVENT_TYPES: ReadonlySet<string> = new Set(["application_fee.refunded", "application_fee.created"]);

/** The whole decision for one verified event. */
export async function handlePlatformEvent(deps: PlatformDeps, event: PlatformEvent): Promise<EventAnswer> {
  const tag = JSON.stringify({ event_id: event.id, type: event.type });
  // MESITA-7128: a Commerce debt's event has Premier's types and the payments
  // universe, so whose it is comes before the mode check.
  let debt: Awaited<ReturnType<typeof debtPaymentOf>>;
  try {
    debt = await debtPaymentOf(deps, event);
  } catch (err) {
    return failed(event, "debt_read", errorMessage(err));
  }
  const payments = debt !== null || PAYMENTS_EVENT_TYPES.has(event.type);
  if (payments && !deps.payments) {
    console.error("[platform-events] not_configured", tag);
    return { status: 503, body: { ok: false, code: "not_configured", error: "Payments Stripe isn't set up on this server" } };
  }
  const universe = payments ? deps.payments!.livemode : deps.livemode;
  if (typeof event.livemode === "boolean" && event.livemode !== universe) {
    console.log("[platform-events] livemode", tag);
    return ignored("livemode");
  }
  const handler = HANDLERS[event.type];
  if (!handler) {
    console.log("[platform-events] unhandled", tag);
    return ignored("unhandled");
  }

  // The replay guard: inserted before the work; a failure stays, noted.
  const created = event.created ?? Math.floor(deps.nowMs / 1000);
  return await oncePerPlatformEvent(deps.admin, { id: event.id, type: event.type, created }, deps.nowMs, tag, () =>
    debt ? debtEvent(deps, event, debt, tag) : handler(deps, event, tag));
}

// ── checkout.session.completed · checkout.session.expired ──────────────────

async function sessionEvent(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const session = event.data?.object ?? {};
  if (metadataOf(session).mesita_kind === "premier_subscription") return await subscriptionEvent(deps, event, tag);
  const target = await targetOfSession(deps, metadataOf(session));
  if (!target) {
    console.log("[platform-events] not_mesita", tag);
    return ignored("not_mesita");
  }
  if (target === "unknown_row") {
    console.error("[platform-events] unknown_row", tag, String(session.id ?? ""));
    return ignored("unknown_row");
  }
  // Stripe says paid: a row still open after its own step is a session id
  // not stored yet, or a read that lagged. 5xx, so Stripe delivers again.
  const saysPaid = event.type === "checkout.session.completed" && session.payment_status === "paid";

  if (target.kind === "place_create") {
    const { row } = target;
    if (row.livemode !== deps.livemode) return ignored("livemode");
    const after = await advanceForPoll(deps.placeDb, deps.stripe, deps.places, row, {
      livemode: deps.livemode,
      nowMs: deps.nowMs,
      background: deps.background,
    });
    if (saysPaid && after.status === "open") return failed(event, "still_open", `place_create row ${row.id} is still open`);
    return { status: 200, body: { ok: true, kind: target.kind, row_id: row.id, outcome: after.status } };
  }

  const { purchase } = target;
  if (purchase.livemode !== deps.livemode) return ignored("livemode");
  const status = await settleRefillPurchase(deps.admin, deps.stripe, purchase, deps.nowMs);
  if (saysPaid && status === "open") return failed(event, "still_open", `premier_refill purchase ${purchase.id} is still open`);
  return { status: 200, body: { ok: true, kind: target.kind, purchase_id: purchase.id, outcome: status } };
}

// ── A Business Premier subscription (MESITA-7478) ──────────────────────────

/** The subscription id an invoice belongs to: parent.subscription_details on
 *  newer API versions, `subscription` on older ones. */
function invoiceSubscription(invoice: Record<string, unknown>): { id: string | null; meta: Record<string, unknown> } {
  const details = ((invoice.parent as Record<string, unknown> | undefined)?.subscription_details ?? invoice.subscription_details ?? {}) as Record<string, unknown>;
  return { id: stripeObjectId(details.subscription) ?? stripeObjectId(invoice.subscription), meta: metadataOf(details) };
}

/** checkout.session.completed · checkout.session.expired (a subscription's
 *  Checkout) · invoice.paid · invoice.payment_failed ·
 *  customer.subscription.updated · customer.subscription.deleted: the event
 *  only NAMES the row, by Mesita's row id in the metadata or by the
 *  subscription's id. The row then takes the step every runner takes
 *  (syncSubscription), which reads Stripe again: no payload is trusted. A
 *  subscription that is not Premier's (Mesita One shares the account) names
 *  no row and is ignored. */
async function subscriptionEvent(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const obj = event.data?.object ?? {};
  const isSession = event.type.startsWith("checkout.session.");
  const isInvoice = event.type.startsWith("invoice.");
  const invoice = isInvoice ? invoiceSubscription(obj) : null;
  const meta = invoice ? invoice.meta : metadataOf(obj);
  const subscriptionId = invoice ? invoice.id : isSession ? stripeObjectId(obj.subscription) : stripeObjectId(obj.id);
  const row = await subscriptionRowOf(deps.admin, { rowId: meta.subscription_row_id, subscriptionId });
  if (!row) {
    console.log("[platform-events] not_mesita", tag);
    return ignored("not_mesita");
  }
  if (row.livemode !== deps.livemode) return ignored("livemode");
  const after = await syncSubscription(deps.admin, deps.stripe, row, deps.nowMs);
  // Stripe says the Checkout is done: a row still open is a session id not
  // stored yet. 5xx, so Stripe delivers again.
  if (event.type === "checkout.session.completed" && after.status === "open") {
    return failed(event, "still_open", `premier_subscription row ${row.id} is still open`);
  }
  return { status: 200, body: { ok: true, kind: "premier_subscription", row_id: row.id, outcome: after.status } };
}

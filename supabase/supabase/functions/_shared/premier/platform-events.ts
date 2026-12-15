// The receiver's rules for Stripe events on Mesita's OWN account
// (MESITA-5672; Genesis Rule 5: the server decides money from Stripe
// webhooks). The Edge Function webhook-stripe-platform-event is the thin
// door; this module decides what an event means, so platform-events.test.ts
// runs it with an in-memory ledger and a fake Stripe. The Connect receiver
// (_shared/wallet/connect-events.ts) is the pattern, and the signature check
// is its verifyStripeSignature (wallet/connect-event-signature.ts), with this
// endpoint's own secret.
//
// Two payments are taken on Mesita's account, each named by
// metadata.mesita_kind on its Checkout session, PaymentIntent and charge:
//   place_create     a paid place add     (place_creation_payments)
//   premier_refill   an Upgrade pack      (premier_refill_purchases)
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
//   premier_subscription  (MESITA-6463, subscription-events.ts; the refund
//       and dispute ends, subscription-endings.ts)
//       Premier as a yearly subscription: checkout.session.completed /
//       expired, customer.subscription.updated / deleted, invoice.paid /
//       payment_failed rewrite the premier_subscriptions row from Stripe
//       (premier_subscription_sync); charge.refunded reaching the Premier line
//       and charge.dispute.created end it now. A subscription invoice's charge
//       carries no metadata: a charge no ledger here knows is resolved
//       PaymentIntent → invoice_payments → invoice → subscription.
//       A 200 that is not a clean success (metadata_mismatch, unknown_row,
//       refunded_duplicate, …) is stored as the event row's error_code and
//       error_detail (ids only).
//   place_create with a subscription  (MESITA-6466)
//       an add that bought Premier as a yearly subscription is paid on a
//       subscription invoice: its session is place_create (the add's row),
//       its subscription premier_subscription. A refund or a dispute of that
//       charge stamps the add's row AND runs the Premier rule above, so a
//       refund of the add's own part keeps Premier and a full one (or a
//       dispute) ends it.
//   the replay guard  stripe_platform_events: the event id is inserted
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

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type EventAnswer, isConnectEvent } from "../wallet/connect-event-shape.ts";
import { duplicateVerdict, inProgress } from "../wallet/connect-event-replay.ts";
import { verifyStripeSignature } from "../wallet/connect-event-signature.ts";
import { errorMessage } from "../core/errors.ts";
import { advanceForPoll } from "../places/place-create-payment.ts";
import { PREMIER_SUBSCRIPTION_KIND } from "./subscription-checkout.ts";
import { premierInvoiceEvent, premierSessionEvent, premierSubscriptionEvent } from "./subscription-events.ts";
import { settleRefillPurchase } from "./premier-purchase.ts";
import { failed, ignored, type PlatformDeps, type PlatformEvent, subDeps } from "./platform-event-deps.ts";
import { metadataOf, targetOfSession } from "./platform-event-target.ts";
import { applicationFeeCreated, applicationFeeRefunded } from "./platform-fee-events.ts";
import { chargeRefunded, disputeClosed, disputeCreated } from "./platform-charge-events.ts";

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
  "application_fee.refunded": applicationFeeRefunded,
  "application_fee.created": applicationFeeCreated,
  "customer.subscription.updated": subscriptionEvent,
  "customer.subscription.deleted": subscriptionEvent,
  "invoice.paid": invoiceEvent,
  "invoice.payment_failed": invoiceEvent,
};

export const PLATFORM_EVENT_TYPES = Object.keys(HANDLERS);

/** The events of the payments universe: compared with deps.payments, not
 *  Premier's mode. */
const PAYMENTS_EVENT_TYPES: ReadonlySet<string> = new Set(["application_fee.refunded", "application_fee.created"]);

/** The whole decision for one verified event. */
export async function handlePlatformEvent(deps: PlatformDeps, event: PlatformEvent): Promise<EventAnswer> {
  const tag = JSON.stringify({ event_id: event.id, type: event.type });
  const payments = PAYMENTS_EVENT_TYPES.has(event.type);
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
  const { error: insErr } = await deps.admin.from("stripe_platform_events").insert({
    id: event.id,
    type: event.type,
    created: event.created ?? Math.floor(deps.nowMs / 1000),
  });
  if (insErr) {
    if (insErr.code !== "23505") {
      console.error("[platform-events] event_insert", tag, insErr.message);
      return failed(event, "event_insert", insErr.message);
    }
    // MESITA-5874: a delivery that died part-way, or failed, left its row
    // unprocessed. Stripe's retry is then no replay: it runs the work again.
    const verdict = await duplicateVerdict(deps.admin, "stripe_platform_events", event.id, deps.nowMs);
    if (verdict === "unreadable") {
      console.error("[platform-events] event_read", tag);
      return failed(event, "event_read", "the event's row could not be read");
    }
    if (verdict === "replay") {
      console.log("[platform-events] replay", tag);
      return ignored("replay");
    }
    if (verdict === "in_progress") {
      console.log("[platform-events] replay_in_progress", tag);
      return inProgress(event.id);
    }
    console.log("[platform-events] replay_unfinished", tag);
  }

  let answer: EventAnswer;
  try {
    answer = await handler(deps, event, tag);
  } catch (err) {
    const message = errorMessage(err);
    console.error("[platform-events] settle_failed", tag, message);
    await noteFailure(deps.admin, event.id, message);
    return failed(event, "settle_failed", message);
  }
  if (answer.status >= 500) {
    await noteFailure(deps.admin, event.id, String(answer.body.error ?? answer.body.reason ?? "failed"));
    return answer;
  }
  const errorCode = typeof answer.body.error_code === "string" ? answer.body.error_code : null;
  const errorDetail = typeof answer.body.error_detail === "string" ? answer.body.error_detail.slice(0, 1000) : null;
  const { error: doneErr } = await deps.admin.from("stripe_platform_events").update({
    processed_at: new Date().toISOString(),
    ...(errorCode ? { error_code: errorCode, error_detail: errorDetail } : {}),
  }).eq("id", event.id);
  if (doneErr) console.error("[platform-events] processed_at", tag, doneErr.message);
  console.log("[platform-events] done", tag, JSON.stringify(answer.body));
  return answer;
}

/** A failed attempt keeps its row, unprocessed, with why (MESITA-5874): the
 *  next delivery reruns it at once (duplicateVerdict), and a row still
 *  unprocessed a day later is a finding of the nightly money check
 *  (wallet_reconcile_run, stripe_event_unfinished): an event Stripe gave up
 *  on is never silent. A note that cannot be written leaves the row
 *  unprocessed all the same; the next delivery past the window reruns it. */
async function noteFailure(admin: SupabaseClient, eventId: string, why: string): Promise<void> {
  const { error } = await admin.from("stripe_platform_events").update({ last_error: why.slice(0, 500) }).eq("id", eventId).is("processed_at", null);
  if (error) console.error("[platform-events] event_note", eventId, error.message);
}

// ── checkout.session.completed · checkout.session.expired ──────────────────

async function sessionEvent(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const session = event.data?.object ?? {};
  if (metadataOf(session).mesita_kind === PREMIER_SUBSCRIPTION_KIND) {
    return await premierSessionEvent(subDeps(deps), event.id, event.type, session);
  }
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

// ── customer.subscription.* · invoice.paid · invoice.payment_failed ────────

async function subscriptionEvent(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const answer = await premierSubscriptionEvent(subDeps(deps), event.id, event.data?.object ?? {});
  if (answer) return answer;
  console.log("[platform-events] not_mesita", tag);
  return ignored("not_mesita");
}

async function invoiceEvent(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const answer = await premierInvoiceEvent(subDeps(deps), event.id, event.data?.object ?? {});
  if (answer) return answer;
  console.log("[platform-events] not_mesita", tag);
  return ignored("not_mesita");
}

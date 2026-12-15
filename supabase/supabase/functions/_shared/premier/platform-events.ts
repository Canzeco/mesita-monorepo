// The receiver's rules for Stripe events on Mesita's OWN account
// (MESITA-5672; Genesis Rule 5: the server decides money from Stripe
// webhooks). The Edge Function webhook-stripe-platform-event is the thin
// door; this module decides what an event means, so platform-events.test.ts
// runs it with an in-memory ledger and a fake Stripe. The Connect receiver
// (_shared/wallet/connect-events.ts) is the pattern, and the signature check
// is its verifyStripeSignature, with this endpoint's own secret.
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
//       a dispute, 30% of the refunded part for a part refund.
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
//   premier_subscription  (MESITA-6463, subscription-events.ts)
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
//       US$10 refund keeps Premier and a full one (or a dispute) ends it.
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
import { type ConnectEvent, type EventAnswer, isConnectEvent } from "../wallet/connect-event-shape.ts";
import { duplicateVerdict, inProgress } from "../wallet/connect-event-replay.ts";
import { verifyStripeSignature } from "../wallet/connect-event-signature.ts";
import { type StripeCall, StripeError, stripeObjectId } from "../integrations/stripe/stripe.ts";
import { readCommissionOf, takeBackCommission } from "../partners/commission.ts";
import type { TakeBackWhy } from "../partners/commission-rules.ts";
import type { PartnerPurchaseKind } from "../partners/admin.ts";
import { errorMessage } from "../core/errors.ts";
import { isUuid } from "../places/place-id.ts";
import { feeAtCharge, type FeeLedgerRow, recordFeeReturned } from "../wallet/fee.ts";
import { purchasesByPaymentIntent } from "../wallet/purchase-pi.ts";
import { recordStripeFee, stripeFeeStore } from "../wallet/stripe-fee.ts";
import { advanceForPoll, placeCreateByPaymentIntent } from "../places/place-create-payment.ts";
import {
  isSubscriptionRow,
  logEvent,
  type PlaceCreateDb,
  type PlaceCreateRow,
  type PlaceDeps,
} from "../places/place-create-row.ts";
import { PLACE_CREATE_STAMP_FROM, stampFromStripe } from "../places/place-create-refunds.ts";
import { subscriptionEventStore, type SubscriptionEventStore } from "./premier-subscriptions.ts";
import { PREMIER_SUBSCRIPTION_KIND } from "./subscription-checkout.ts";
import { premierNoticeSender, type PremierNoticeSender, premierTakeOverSender, type PremierTakeOverSender } from "./subscription-notices.ts";
import {
  premierChargeRefunded,
  premierDisputeCreated,
  premierInvoiceEvent,
  premierSessionEvent,
  premierSubscriptionEvent,
  type SubDeps,
} from "./subscription-events.ts";
import {
  readRefillPurchase,
  REFILL_STAMP_FROM,
  type RefillPurchase,
  settleRefillPurchase,
  stampRefillPurchase,
} from "./premier-purchase.ts";

/** A Stripe event; the same envelope on either account. */
export type PlatformEvent = ConnectEvent;

export type PlatformDeps = {
  admin: SupabaseClient;
  /** Mesita's own key, the one that opened the Checkout. */
  stripe: StripeCall;
  /** The key's universe; an event from the other one is acknowledged and ignored. */
  livemode: boolean;
  nowMs: number;
  placeDb: PlaceCreateDb;
  places: PlaceDeps;
  /** Runs a place's create past the answer, as the return poll does. */
  background: (p: Promise<unknown>) => void;
  /** Mesita's own account in the payments universe (PAYMENTS_STRIPE_MODE),
   *  where a voucher charge's ApplicationFee lives (MESITA-5839). null or
   *  absent: that key is not set, and a payments event answers 503. */
  payments?: { stripe: StripeCall; livemode: boolean } | null;
  /** premier_subscriptions' event store (MESITA-6463); absent, the real one
   *  on `admin`. */
  subs?: SubscriptionEventStore;
  /** Who is told of a failed Premier renewal (MESITA-6472); absent, the real
   *  sender on `admin`. */
  notices?: PremierNoticeSender;
  /** Who is offered a guest's ended Premier (MESITA-6479); absent, the real
   *  sender on `admin`. */
  takeOver?: PremierTakeOverSender;
};

function subDeps(deps: PlatformDeps): SubDeps {
  return {
    subs: deps.subs ?? subscriptionEventStore(deps.admin),
    stripe: deps.stripe,
    livemode: deps.livemode,
    nowMs: deps.nowMs,
    notices: deps.notices ?? premierNoticeSender(deps.admin),
    takeOver: deps.takeOver ?? premierTakeOverSender(deps.admin),
  };
}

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

function ignored(reason: string): EventAnswer {
  return { status: 200, body: { ok: true, ignored: reason } };
}

function failed(event: PlatformEvent, reason: string, error: string): EventAnswer {
  return { status: 500, body: { ok: false, code: "settle_failed", reason, event_id: event.id, error } };
}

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

// ── The row an event names ─────────────────────────────────────────────────

type Target =
  | { kind: "place_create"; row: PlaceCreateRow }
  | { kind: "premier_refill"; purchase: RefillPurchase };

function metadataOf(obj: Record<string, unknown>): Record<string, unknown> {
  return (obj.metadata ?? {}) as Record<string, unknown>;
}

function paymentIntentOf(obj: Record<string, unknown>): string | null {
  const pi = obj.payment_intent;
  if (typeof pi === "string") return pi || null;
  if (pi && typeof pi === "object") return String((pi as { id?: unknown }).id ?? "") || null;
  return null;
}

/** The row a Checkout session's metadata names; null for any other kind. */
async function targetOfSession(deps: PlatformDeps, meta: Record<string, unknown>): Promise<Target | "unknown_row" | null> {
  if (meta.mesita_kind === "place_create") {
    const row = isUuid(meta.row_id) ? await deps.placeDb.get(meta.row_id) : null;
    return row ? { kind: "place_create", row } : "unknown_row";
  }
  if (meta.mesita_kind === "premier_refill") {
    const purchase = isUuid(meta.purchase_id) ? await readRefillPurchase(deps.admin, { id: meta.purchase_id }) : null;
    return purchase ? { kind: "premier_refill", purchase } : "unknown_row";
  }
  return null;
}

/** The row a charge paid. A charge carries its PaymentIntent's metadata, so
 *  the kind and the row id are read there; a dispute carries none, so its
 *  PaymentIntent finds the row in either ledger. A charge of another
 *  mesita_kind is never looked up; a row whose stored PaymentIntent is not
 *  the charge's is not this charge's row. */
async function targetOfCharge(deps: PlatformDeps, meta: Record<string, unknown>, pi: string | null): Promise<Target | null> {
  const kind = typeof meta.mesita_kind === "string" && meta.mesita_kind ? meta.mesita_kind : null;
  if (kind && kind !== "place_create" && kind !== "premier_refill") return null;
  if (kind !== "premier_refill") {
    const row = isUuid(meta.row_id)
      ? await deps.placeDb.get(meta.row_id)
      : pi
      ? await placeCreateByPaymentIntent(deps.admin, pi)
      : null;
    if (row && (!pi || !row.payment_intent_id || row.payment_intent_id === pi)) return { kind: "place_create", row };
    if (kind) return null;
  }
  const purchase = isUuid(meta.purchase_id)
    ? await readRefillPurchase(deps.admin, { id: meta.purchase_id })
    : pi
    ? await readRefillPurchase(deps.admin, { paymentIntent: pi })
    : null;
  if (purchase && (!pi || !purchase.stripe_payment_intent_id || purchase.stripe_payment_intent_id === pi)) {
    return { kind: "premier_refill", purchase };
  }
  return null;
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

// ── charge.refunded · charge.dispute.created ───────────────────────────────

async function chargeRefunded(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const charge = event.data?.object ?? {};
  const meta = metadataOf(charge);
  const pi = paymentIntentOf(charge);
  const target = await targetOfCharge(deps, meta, pi);
  if (!target) {
    const premier = pi && mayBeSubscriptionCharge(meta) && typeof charge.id === "string"
      ? await premierChargeRefunded(subDeps(deps), event.id, charge.id, pi)
      : null;
    if (premier) return premier;
    console.log("[platform-events] not_mesita", tag);
    return ignored("not_mesita");
  }
  let answer: EventAnswer;
  if (charge.refunded !== true) {
    // Part of the charge went back: the sale stands, the row keeps its status.
    console.log("[platform-events] partial_refund", tag, JSON.stringify({ ...idOf(target), amount_refunded: charge.amount_refunded ?? null }));
    answer = await withCommission(deps, target, "refund", { status: 200, body: { ok: true, kind: target.kind, ...idOf(target), outcome: "partial_refund_logged" } });
  } else {
    answer = await withCommission(deps, target, "refund", await stamp(deps, event, target, "refunded"));
  }
  return await withAddSubscription(target, answer, () =>
    pi && typeof charge.id === "string" ? premierChargeRefunded(subDeps(deps), event.id, charge.id, pi) : Promise.resolve(null));
}

/** MESITA-6466: an add sold with a subscription also runs the Premier rule
 *  for the same charge (premierChargeRefunded · premierDisputeCreated): a
 *  refund under the Premier line keeps it, a full one or a dispute ends it.
 *  Its answer rides as `premier`; a 5xx of its own is the event's 5xx, so
 *  Stripe delivers it again (the add's stamp is a no-op the second time). */
async function withAddSubscription(
  target: Target,
  answer: EventAnswer,
  premier: () => Promise<EventAnswer | null>,
): Promise<EventAnswer> {
  if (answer.status !== 200 || target.kind !== "place_create" || !isSubscriptionRow(target.row) || !target.row.stripe_subscription_id) return answer;
  const sub = await premier();
  if (!sub) return answer;
  if (sub.status >= 500) return sub;
  return { ...answer, body: { ...answer.body, premier: sub.body } };
}

async function disputeCreated(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const dispute = event.data?.object ?? {};
  const pi = paymentIntentOf(dispute);
  const target = pi ? await targetOfCharge(deps, {}, pi) : null;
  if (!target) {
    const premier = pi ? await premierDisputeCreated(subDeps(deps), event.id, typeof dispute.id === "string" ? dispute.id : null, pi) : null;
    if (premier) return premier;
    console.log("[platform-events] dispute_unmatched", tag, pi ?? "");
    return ignored("dispute_unmatched");
  }
  const disputeId = typeof dispute.id === "string" ? dispute.id : null;
  const answer = await withCommission(deps, target, "dispute", await stamp(deps, event, target, "disputed", disputeId));
  return await withAddSubscription(target, answer, () => pi ? premierDisputeCreated(subDeps(deps), event.id, disputeId, pi) : Promise.resolve(null));
}

/** A charge no ledger here knows may be a subscription invoice's (it carries
 *  no metadata) or say it is one; a charge of another kind is never looked
 *  up. */
function mayBeSubscriptionCharge(meta: Record<string, unknown>): boolean {
  const kind = meta.mesita_kind;
  return kind === undefined || kind === null || kind === "" || kind === PREMIER_SUBSCRIPTION_KIND;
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

// ── The partner's commission (MESITA-5786) ─────────────────────────────────

/** The purchase's partner code and mode, read from the row the event named. */
function codeOf(target: Target): { kind: PartnerPurchaseKind; id: string; code: string | null; livemode: boolean } {
  return target.kind === "place_create"
    ? { kind: "place_create", id: target.row.id, code: target.row.partner_code ?? null, livemode: target.row.livemode }
    : { kind: "premier", id: target.purchase.id, code: target.purchase.partner_code ?? null, livemode: target.purchase.livemode };
}

/** After the row's own stamp: a purchase paid with a partner code takes its
 *  commission back (partners/commission.ts takeBackCommission): a pending
 *  one is voided, a transferred one reversed or owed. A purchase with no
 *  code touches no partner row. A failure throws, so the event answers 5xx
 *  and Stripe delivers it again; the stamp is a no-op the second time. */
async function withCommission(deps: PlatformDeps, target: Target, why: TakeBackWhy, answer: EventAnswer): Promise<EventAnswer> {
  const p = codeOf(target);
  if (!p.code || p.livemode !== deps.livemode || answer.status !== 200) return answer;
  const commission = await takeBackCommission(deps.admin, deps.stripe, p.kind, p.id, why);
  return { ...answer, body: { ...answer.body, commission } };
}

/** charge.dispute.closed: a dispute Mesita won does not send the commission
 *  again by itself (Pato, MESITA-5786: a won dispute is rare and a second
 *  transfer by hand is safer than an automatic one). It is logged at error
 *  level for him with what was taken back; any other close is logged. */
async function disputeClosed(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const dispute = event.data?.object ?? {};
  const pi = paymentIntentOf(dispute);
  const target = pi ? await targetOfCharge(deps, {}, pi) : null;
  if (!target) {
    console.log("[platform-events] dispute_unmatched", tag, pi ?? "");
    return ignored("dispute_unmatched");
  }
  const status = typeof dispute.status === "string" ? dispute.status : "";
  const p = codeOf(target);
  const row = p.code ? await readCommissionOf(deps.admin, p.kind, p.id) : null;
  const fields = {
    event_id: event.id,
    dispute_id: typeof dispute.id === "string" ? dispute.id : null,
    dispute_status: status,
    ...idOf(target),
    commission_id: row?.id ?? null,
    commission_status: row?.status ?? null,
    taken_back_cents: row?.taken_back_cents ?? 0,
    currency: row?.currency ?? null,
  };
  if (status === "won" && row && row.taken_back_cents > 0) {
    console.error("[partner-commission] dispute_won_resend_by_hand", JSON.stringify(fields));
    return { status: 200, body: { ok: true, kind: target.kind, ...idOf(target), outcome: "dispute_won_logged", commission_id: row.id } };
  }
  console.log("[platform-events] dispute_closed", tag, JSON.stringify(fields));
  return { status: 200, body: { ok: true, kind: target.kind, ...idOf(target), outcome: "dispute_closed_logged" } };
}

// ── application_fee.refunded ───────────────────────────────────────────────

/** An ApplicationFee event's charge, read on the place's account, and the
 *  PaymentIntent it names; or the answer that ends the event. The fee names
 *  its charge and the place's account. An account that is not one of ours
 *  and a charge Stripe refuses to show (a 4xx but 429, MESITA-5888) are
 *  acknowledged and ignored: Stripe's retries could never change either. A
 *  5xx, a 429 or a network failure throws, so the event answers 500 and
 *  Stripe retries. */
async function feeCharge(
  deps: PlatformDeps,
  event: PlatformEvent,
  tag: string,
): Promise<{ feeId: string; account: string; pi: string } | EventAnswer> {
  const fee = event.data?.object ?? {};
  const feeId = typeof fee.id === "string" && fee.id.startsWith("fee_") ? fee.id : null;
  const chargeId = stripeObjectId(fee.charge);
  const account = stripeObjectId(fee.account);
  if (!feeId || !chargeId || !account) {
    console.log("[platform-events] fee_shape", tag);
    return ignored("fee_shape");
  }
  const { data: acct, error: acctErr } = await deps.admin.from("place_payment_accounts").select("stripe_account_id")
    .eq("stripe_account_id", account).maybeSingle();
  if (acctErr) throw new Error(`account_read: ${acctErr.message}`);
  if (!acct) {
    console.log("[platform-events] unknown_account", tag, account);
    return ignored("unknown_account");
  }
  let charge: Record<string, unknown>;
  try {
    charge = await deps.payments!.stripe("GET", `charges/${encodeURIComponent(chargeId)}`, undefined, { stripeAccount: account });
  } catch (err) {
    if (err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429) {
      console.error("[platform-events] charge_unreadable", tag, JSON.stringify({ charge: chargeId, account, status: err.httpStatus, code: err.code }));
      return ignored("charge_unreadable");
    }
    throw err;
  }
  const pi = paymentIntentOf(charge);
  if (!pi || stripeObjectId(charge.application_fee) !== feeId) {
    console.log("[platform-events] fee_unmatched", tag, chargeId);
    return ignored("fee_unmatched");
  }
  return { feeId, account, pi };
}

function isAnswer(v: unknown): v is EventAnswer {
  return !!v && typeof v === "object" && "status" in v && "body" in v;
}

/** Mesita's fee on a voucher charge came back, in part or whole, by
 *  Mesita's refund or by hand in Stripe's dashboard. The charge (feeCharge)
 *  names the PaymentIntent, and the PaymentIntent the purchase rows. Only
 *  rows marked 'application_fee' take a number, and it is Stripe's
 *  cumulative amount_refunded read now (recordFeeReturned), so a replay, a
 *  late delivery or the Connect receiver landing first all end on one
 *  number. A fee of an account or a charge that is not one of ours, or of
 *  rows not marked, is acknowledged and ignored. */
async function applicationFeeRefunded(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const found = await feeCharge(deps, event, tag);
  if (isAnswer(found)) return found;
  const rows = await purchasesByPaymentIntent<FeeLedgerRow & { amount_cents: number }>(
    deps.admin,
    found.pi,
    "id, amount_cents, application_fee_cents, fee_collected, currency",
  );
  if (!rows.some(feeAtCharge)) {
    console.log("[platform-events] fee_no_marked_row", tag, found.pi);
    return ignored("no_marked_row");
  }
  const cents = await recordFeeReturned(deps.admin, deps.payments!.stripe, found.feeId, rows);
  return {
    status: 200,
    body: { ok: true, kind: "voucher_fee", purchase_id: rows[0].id, outcome: cents === null ? "not_recorded" : "fee_returned", fee_returned_cents: cents },
  };
}

/** MESITA-5888: Stripe created Mesita's fee on a voucher charge, so the
 *  platform's side of the charge now exists: Stripe's processing fee is
 *  stored on the purchase rows by its one writer (recordStripeFee, once per
 *  row), the same number the admin ticket would read later. A charge with no
 *  rows of ours is ignored; Stripe having no fee line yet is a 200 (the
 *  ticket still reads it later); a read that failed is a 500, so Stripe
 *  delivers again. */
async function applicationFeeCreated(deps: PlatformDeps, event: PlatformEvent, tag: string): Promise<EventAnswer> {
  const found = await feeCharge(deps, event, tag);
  if (isAnswer(found)) return found;
  const store = stripeFeeStore(deps.admin);
  const rows = await store.rows(found.pi);
  if (rows.length === 0) {
    console.log("[platform-events] fee_no_rows", tag, found.pi);
    return ignored("no_rows");
  }
  const outcome = await recordStripeFee(store, deps.payments!.stripe, { paymentIntent: found.pi, account: found.account });
  if (outcome === "failed") return failed(event, "stripe_fee_failed", `the Stripe fee of ${found.pi} could not be stored`);
  return { status: 200, body: { ok: true, kind: "voucher_stripe_fee", purchase_id: rows[0].id, outcome } };
}

function idOf(target: Target): Record<string, string> {
  return target.kind === "place_create" ? { row_id: target.row.id } : { purchase_id: target.purchase.id };
}

/** A refund or a dispute on a row a runner holds: logged at error level and
 *  thrown, so the event answers 5xx and its row stays unprocessed with this
 *  note (noteFailure). Stripe delivers it again after the runner let go; if
 *  the row never settles before Stripe gives up (about 3 days), the nightly
 *  money check shows the event, to be stamped by hand (MESITA-5874). */
function busy(event: PlatformEvent, to: "refunded" | "disputed", what: string): never {
  console.error("[platform-events] stamp_waiting", JSON.stringify({ event_id: event.id, type: event.type, to, row: what }));
  throw new Error(`row_busy: ${what}`);
}

/** Stamps the row refunded or disputed with one conditional UPDATE from the
 *  status it was read in. A row that moved meanwhile is read again once. A
 *  row a runner holds (open, creating) is busy(): the event answers 5xx and
 *  Stripe delivers it again after the runner let go. Any other status is
 *  left as it is. */
async function stamp(
  deps: PlatformDeps,
  event: PlatformEvent,
  target: Target,
  to: "refunded" | "disputed",
  disputeId: string | null = null,
): Promise<EventAnswer> {
  const level = to === "disputed" ? "error" : "log";
  const answer = (outcome: string, from: string): EventAnswer => ({
    status: 200,
    body: { ok: true, kind: target.kind, ...idOf(target), outcome, from },
  });

  if (target.kind === "place_create") {
    let row = target.row;
    for (let pass = 0; pass < 2; pass++) {
      if (row.status === "open" || row.status === "creating") busy(event, to, `place_create ${row.id} is ${row.status}`);
      if (!PLACE_CREATE_STAMP_FROM[to].includes(row.status)) return answer("unchanged", row.status);
      if (await stampFromStripe(deps.placeDb, row, to)) {
        logEvent(to, { row_id: row.id, via: "stripe_event", event_id: event.id, from: row.status, dispute_id: disputeId }, level);
        return answer(to, row.status);
      }
      row = (await deps.placeDb.get(row.id)) ?? row;
    }
    throw new Error(`row_moving: place_create ${row.id}`);
  }

  let purchase = target.purchase;
  for (let pass = 0; pass < 2; pass++) {
    if (purchase.status === "open") busy(event, to, `premier_refill ${purchase.id} is open`);
    if (!REFILL_STAMP_FROM[to].includes(purchase.status)) return answer("unchanged", purchase.status);
    if (await stampRefillPurchase(deps.admin, purchase, to)) {
      console[level](
        `[premier-refill] ${to}`,
        JSON.stringify({ purchase_id: purchase.id, place: purchase.place_id, via: "stripe_event", event_id: event.id, from: purchase.status, dispute_id: disputeId }),
      );
      return answer(to, purchase.status);
    }
    purchase = (await readRefillPurchase(deps.admin, { id: purchase.id })) ?? purchase;
  }
  throw new Error(`row_moving: premier_refill ${purchase.id}`);
}

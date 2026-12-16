// What Stripe tells Mesita about payouts and the people paid (MESITA-7129).
// webhook-stripe-payout-event is the thin door.
//
// These are Stripe's v2 "thin" events: they name what changed and carry
// nothing else, and Stripe sends them to a destination of their own, with its
// own signing secret. The signature is the same scheme as every other Stripe
// webhook here (wallet/connect-event-signature.ts).
//
// An event is only a reason to look. The payout or the person is read again
// from Stripe and stored as it is now, so a repeated, late or out-of-order
// event changes nothing.
//
//   v2.money_management.payout_intent.*    the payout: syncPayout
//   v2.core.account[…].* , v2.core.account.*
//   v2.money_management.payout_method.*    the person: refreshPayee
//
// Answers: 503 not_configured (no secret, or no payouts key) · 400
// bad_signature | stale_event | not an event · 404 not_available (the flag is
// off; Stripe delivers again for three days) · 200 {ok, ignored: livemode |
// unhandled | replay | not_mesita | unknown_payee} · 200 {ok, kind, …} · 409
// replay_in_progress · 500 settle_failed (Stripe delivers again).

import { runInBackground } from "../core/background.ts";
import { flagOn } from "../core/flags.ts";
import { ignored } from "../premier/platform-event-deps.ts";
import { oncePerPlatformEvent } from "../premier/platform-event-once.ts";
import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { sendRefundNotices } from "../refunds/refund-notices.ts";
import { verifyStripeSignature } from "../wallet/connect-event-signature.ts";
import { type PayoutDeps, readPayeeByRecipient, refreshPayee } from "./payee.ts";
import { readPayout, readPayoutByStripeId, syncPayout } from "./payout.ts";

export type PayoutEvent = {
  id: string;
  type: string;
  livemode: boolean;
  created: string;
  /** The account the event happened on, when it is not Mesita's own. */
  context?: string | null;
  related_object?: { id?: string } | null;
};

function isPayoutEvent(v: unknown): v is PayoutEvent {
  const e = v as (PayoutEvent & { object?: unknown }) | null;
  return !!e && typeof e === "object" && e.object === "v2.core.event" && typeof e.id === "string" && e.id.startsWith("evt_") &&
    typeof e.type === "string" && typeof e.livemode === "boolean";
}

/** Everything before an event is trusted: the secret, the signature over the
 *  raw body, the JSON, the envelope. `run` is the first thing that touches the
 *  database. */
export async function receivePayoutEvent(
  input: { raw: string; signature: string | null; secret: string; nowSec: number },
  run: (event: PayoutEvent) => Promise<EventAnswer>,
): Promise<EventAnswer> {
  if (!input.secret) return { status: 503, body: { ok: false, code: "not_configured", error: "STRIPE_PAYOUTS_WEBHOOK_SECRET is not set" } };
  const verdict = await verifyStripeSignature(input.raw, input.signature, input.secret, input.nowSec);
  if (!verdict.ok) {
    console.error(`[payout-events] ${verdict.code}`);
    return { status: 400, body: { ok: false, code: verdict.code, error: verdict.code === "stale_event" ? "Signature older than 5 minutes" : "Bad signature" } };
  }
  let event: unknown;
  try {
    event = JSON.parse(input.raw);
  } catch {
    return { status: 400, body: { ok: false, error: "Invalid JSON" } };
  }
  if (!isPayoutEvent(event)) return { status: 400, body: { ok: false, error: "Not a Stripe v2 event" } };
  return await run(event);
}

/** The whole decision for one verified event. */
export async function handlePayoutEvent(deps: PayoutDeps, event: PayoutEvent, nowMs: number): Promise<EventAnswer> {
  if (!(await flagOn(deps.admin, "global_payouts"))) return { status: 404, body: { ok: false, code: "not_available", error: "Not available" } };
  if (!deps.stripe) return { status: 503, body: { ok: false, code: "not_configured", error: "The payouts key isn't set on this server" } };
  if (event.livemode !== deps.livemode) return ignored("livemode");

  const about = event.related_object?.id ?? "";
  let work: (() => Promise<EventAnswer>) | null = null;
  if (event.type.startsWith("v2.money_management.payout_intent.")) work = () => payoutEvent(deps, about);
  else if (/^v2\.core\.account[.[]/.test(event.type)) work = () => payeeEvent(deps, about);
  else if (event.type.startsWith("v2.money_management.payout_method.")) work = () => payeeEvent(deps, event.context ?? "");
  if (!work) return ignored("unhandled");

  const created = Math.floor(Date.parse(event.created) / 1000);
  const tag = JSON.stringify({ event_id: event.id, type: event.type });
  return await oncePerPlatformEvent(
    deps.admin,
    { id: event.id, type: event.type, created: Number.isFinite(created) ? created : Math.floor(nowMs / 1000) },
    nowMs,
    tag,
    work,
  );
}

const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

async function payoutEvent(deps: PayoutDeps, stripeId: string): Promise<EventAnswer> {
  let payoutId = (await readPayoutByStripeId(deps.admin, stripeId))?.id ?? null;
  if (!payoutId) {
    // The event can beat Stripe's own answer to the press that sent it: the
    // payout names Mesita's row.
    const intent = await deps.stripe!("GET", `money_management/payout_intents/${stripeId}`);
    const named = (intent.metadata as Record<string, unknown> | null | undefined)?.mesita_payout_id;
    payoutId = typeof named === "string" && UUID_RE.test(named) ? ((await readPayout(deps.admin, named))?.id ?? null) : null;
  }
  if (!payoutId) return ignored("not_mesita");
  const payout = await syncPayout(deps, payoutId, stripeId);
  if (payout.kind === "refund") runInBackground(sendRefundNotices(deps.admin, { key: payout.id }));
  return { status: 200, body: { ok: true, kind: "payout", payout_id: payout.id, outcome: payout.status } };
}

async function payeeEvent(deps: PayoutDeps, recipientId: string): Promise<EventAnswer> {
  const payee = recipientId ? await readPayeeByRecipient(deps.admin, recipientId) : null;
  if (!payee) return ignored("unknown_payee");
  const after = await refreshPayee(deps, payee);
  return { status: 200, body: { ok: true, kind: "payee", payee_id: payee.id, ready: after.payee.ready, bank_changed: after.changed } };
}

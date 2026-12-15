// The plan bought with a paid add (MESITA-5712, MESITA-7025 split it out of
// place-create-payment.ts): once the place exists, the one-time year through
// premier_add_days, or the yearly subscription adopted (MESITA-6466).

import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { REFILL_PACK_DAYS } from "../premier/premier-purchase.ts";
import { stateOf } from "../premier/subscription-events.ts";
import type { SyncResult } from "../premier/premier-subscriptions.ts";
import {
  isSubscriptionRow,
  logEvent,
  nowIso,
  PLAN_GRANT_ALERT_AT,
  PLAN_UNLISTED_WAIT_MS,
  type PlaceCreateDb,
  type PlaceCreateRow,
  type PlaceDeps,
  type PlanGrantResult,
  stepCommission,
  type Where,
} from "./place-create-row.ts";
import { planRequestId, subscriptionPlaceKey } from "./place-create-session.ts";
import { refundPlan } from "./place-create-refunds.ts";

// ── The plan bought with the place (MESITA-5712) ─────────────────────────

/** A created row: its plan starts, then the partner's commission steps on
 *  the row as the plan left it. A plan still pending or refunding keeps the
 *  commission waiting (the cron transfers 50% of what was kept once the
 *  plan is final), so a plan refunded here is never commissioned. */
export async function createdThenCommission(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
): Promise<PlaceCreateRow> {
  const after = await startPlanAfterCreate(db, stripe, places, row);
  await stepCommission(db, stripe, after);
  return after;
}

/** Right after the create: the plan starts now if the row owes one. Never
 *  throws: an error leaves the plan pending for the next runner. */
export async function startPlanAfterCreate(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
): Promise<PlaceCreateRow> {
  if (row.status !== "created" || (row.plan_status !== "pending" && row.plan_status !== "refund_pending")) return row;
  try {
    return await advancePlan(db, stripe, places, row);
  } catch (err) {
    logEvent("plan_step_failed", { row_id: row.id, error: String(err) }, "error");
    return row;
  }
}

/** One step of a created row's plan: pending → the grant, refund_pending →
 *  the plan's refund. Any other row answers as it is. */
export function advancePlan(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
  nowMs: number = Date.now(),
): Promise<PlaceCreateRow> {
  if (row.status !== "created") return Promise.resolve(row);
  if (row.plan_status === "pending") return grantPlan(db, stripe, places, row, nowMs);
  if (row.plan_status === "refund_pending") return refundPlan(db, stripe, row, places);
  return Promise.resolve(row);
}

/** Writes the plan's year through premier_add_days (request id
 *  `place_create:<row id>`, so a second runner's write is a replay), then
 *  pending → granted. An error keeps it pending with the count. `unlisted`
 *  (the place is paused, perhaps for a day) keeps it pending too, retried by
 *  every runner until PLAN_UNLISTED_WAIT_MS after the payment (MESITA-5893);
 *  any other refusal (archived, already a year queued), or `unlisted` past
 *  that wait, refunds the plan's part only. The place is never refunded
 *  here. */
async function grantPlan(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
  nowMs: number = Date.now(),
): Promise<PlaceCreateRow> {
  if (row.status !== "created" || row.plan_status !== "pending" || !row.place_id) return row;
  const tier = row.plan_tier;
  if (tier !== 1 && tier !== 2) return row;
  if (isSubscriptionRow(row)) return await startSubscriptionPlan(db, stripe, places, row, tier);
  const where: Where = { status: "created", plan_status: "pending" };
  let res: PlanGrantResult;
  try {
    res = await places.addPlanDays({
      placeId: row.place_id,
      tier,
      days: REFILL_PACK_DAYS,
      by: row.consumer_id ?? "",
      requestId: planRequestId(row.id),
    });
  } catch (err) {
    const count = row.plan_grant_attempts + 1;
    const moved = await db.move(row.id, { ...where, plan_grant_attempts: row.plan_grant_attempts }, { plan_grant_attempts: count });
    const fields = { row_id: row.id, place_id: row.place_id, plan_grant_attempts: count, error: String(err) };
    if (count >= PLAN_GRANT_ALERT_AT) logEvent("plan_grant_failed", fields, "error");
    else logEvent("plan_grant_retry", fields);
    return moved ?? (await db.get(row.id)) ?? row;
  }
  if (res.result === "ok") {
    const done = await db.move(row.id, where, { plan_status: "granted", plan_granted_at: nowIso() });
    if (done) logEvent("plan_granted", { row_id: row.id, place_id: row.place_id, tier, replayed: res.replayed });
    const now = done ?? (await db.get(row.id)) ?? row;
    if (!done && now.plan_status !== "granted") {
      // Another runner was refused while this one wrote: the days stand.
      // refundPlan asks whether they do before it refunds, so a refund the
      // next pass would make becomes granted instead; one already made (or
      // disputed) is a guest holding both, and this alert is the line Pato
      // acts on.
      const alert = now.plan_status === "refunded" || now.plan_status === "disputed";
      logEvent(alert ? "plan_granted_after_refund_alert" : "plan_granted_after_refusal", {
        row_id: row.id,
        place_id: row.place_id,
        plan_status: now.plan_status,
        plan_amount_cents: row.plan_amount_cents,
      }, "error");
    }
    return now;
  }
  const paidMs = Date.parse(row.paid_at ?? row.created_at);
  if (res.code === "unlisted" && Number.isFinite(paidMs) && nowMs - paidMs < PLAN_UNLISTED_WAIT_MS) {
    // A paused place may be listed again: the plan waits, it is not refunded yet.
    const count = row.plan_grant_attempts + 1;
    const moved = await db.move(row.id, { ...where, plan_grant_attempts: row.plan_grant_attempts }, { plan_grant_attempts: count });
    logEvent("plan_grant_waiting", { row_id: row.id, place_id: row.place_id, code: res.code, plan_grant_attempts: count },
      count === PLAN_GRANT_ALERT_AT ? "error" : "log");
    return moved ?? (await db.get(row.id)) ?? row;
  }
  const pending = await db.move(row.id, where, { plan_status: "refund_pending", plan_refund_code: res.code });
  if (!pending) return (await db.get(row.id)) ?? row;
  logEvent("plan_refund_pending", { row_id: row.id, place_id: row.place_id, tier, code: res.code }, "error");
  return await refundPlan(db, stripe, pending, places);
}

/** A subscription row's plan, once its place exists (MESITA-6466): the
 *  subscription's metadata.place_id moves from the payment row to the place
 *  (so the webhook's cross-check matches the premier_subscriptions row),
 *  then premier_subscription_sync adopts it under this row's id, from what
 *  Stripe says now; the place, payer and tier are this row's, never the
 *  metadata's. A second runner rewrites the same row (no second row). The
 *  place already holding live Premier (it cannot, for a place just made)
 *  cancels this subscription and refunds the plan's part. Anything else
 *  stays pending, counted, for the next runner. */
async function startSubscriptionPlan(
  db: PlaceCreateDb,
  stripe: StripeCall,
  places: PlaceDeps,
  row: PlaceCreateRow,
  tier: 1 | 2,
): Promise<PlaceCreateRow> {
  const where: Where = { status: "created", plan_status: "pending" };
  const retry = async (why: string): Promise<PlaceCreateRow> => {
    const count = row.plan_grant_attempts + 1;
    const moved = await db.move(row.id, { ...where, plan_grant_attempts: row.plan_grant_attempts }, { plan_grant_attempts: count });
    const fields = { row_id: row.id, place_id: row.place_id, subscription_id: row.stripe_subscription_id ?? null, plan_grant_attempts: count, error: why };
    logEvent(count >= PLAN_GRANT_ALERT_AT ? "subscription_start_failed" : "subscription_start_retry", fields, count >= PLAN_GRANT_ALERT_AT ? "error" : "log");
    return moved ?? (await db.get(row.id)) ?? row;
  };
  const subId = row.stripe_subscription_id;
  if (!subId || !row.place_id) return await retry("no_subscription");
  if (!places.syncSubscription) return await retry("no_writer");
  let res: SyncResult;
  try {
    const sub = await stripe(
      "POST",
      `subscriptions/${encodeURIComponent(subId)}`,
      { metadata: { place_id: row.place_id } },
      { idempotencyKey: subscriptionPlaceKey(row.id) },
    );
    const state = stateOf(sub, { sessionId: row.checkout_session_id, adopt: true, livemode: row.livemode });
    res = await places.syncSubscription(row.id, {
      ...state,
      subscription_id: state.subscription_id ?? subId,
      place_id: row.place_id,
      payer_id: row.consumer_id,
      tier: state.tier ?? tier,
    });
  } catch (err) {
    return await retry(String(err));
  }
  if (res.outcome === "synced" || res.outcome === "terminal") {
    // terminal: the row was written and has ended since (a refund, a
    // dispute); the plan did start.
    const done = await db.move(row.id, where, { plan_status: "granted", plan_granted_at: nowIso() });
    if (done) logEvent("subscription_started", { row_id: row.id, place_id: row.place_id, tier, subscription_id: subId, status: res.to ?? res.status ?? null });
    return done ?? (await db.get(row.id)) ?? row;
  }
  if (res.outcome === "duplicate") {
    const pending = await db.move(row.id, where, { plan_status: "refund_pending", plan_refund_code: "premier_already_active" });
    if (!pending) return (await db.get(row.id)) ?? row;
    logEvent("plan_refund_pending", { row_id: row.id, place_id: row.place_id, tier, code: "premier_already_active" }, "error");
    return await refundPlan(db, stripe, pending, places);
  }
  // unknown_row (Stripe's subscription is not live: incomplete, or ended
  // before the place was made) or a mismatch: a person looks at the alert.
  return await retry(`sync_${res.outcome}`);
}

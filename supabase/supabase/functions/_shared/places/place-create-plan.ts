// The plan bought with a paid add (MESITA-5712, MESITA-7025 split it out of
// place-create-payment.ts): once the place exists, the one-time year through
// premier_add_days. The subscription mode left with MESITA-7312.

import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { REFILL_PACK_DAYS } from "../premier/premier-purchase.ts";
import {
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
import { planRequestId } from "./place-create-session.ts";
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

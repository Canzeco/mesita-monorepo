// The paid add's refunds (MESITA-5180, MESITA-7025 split them out of
// place-create-payment.ts): the whole payment, the plan's part, the
// subscription cancelled before either, and a refund or dispute made in Stripe.

import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { toStripeAmount } from "../wallet/money.ts";
import { resumeOtherCollection } from "../premier/keep-collection.ts";
import {
  isSubscriptionRow,
  logEvent,
  nowIso,
  type PlaceCreateDb,
  type PlaceCreateRow,
  type PlaceCreateStatus,
  type PlaceDeps,
  REFUND_ALERT_AT,
  REFUNDED_IN_STRIPE,
  stepCommission,
  type Where,
} from "./place-create-row.ts";
import { planRefundKey, planRequestId, refundKey, subscriptionCancelKey } from "./place-create-session.ts";

/** Cancels a subscription row's subscription now, before any refund of it,
 *  so a refunded add never renews. A Stripe refusal (4xx other than 429:
 *  already cancelled, gone) counts as done and is logged; any other failure
 *  answers false and the refund waits for the next pass. A row with no
 *  subscription answers true. */
async function cancelRowSubscription(stripe: StripeCall, row: PlaceCreateRow): Promise<boolean> {
  const subId = row.stripe_subscription_id;
  if (!subId) return true;
  try {
    const sub = await stripe("DELETE", `subscriptions/${encodeURIComponent(subId)}`, undefined, { idempotencyKey: subscriptionCancelKey(row.id) });
    logEvent("subscription_cancelled", { row_id: row.id, subscription_id: subId });
    // Stripe's cancel stops every invoice of the customer (MESITA-6495): the
    // same user's other Premier renewals get their collection back. The
    // cancel stands either way, so a failure here is logged only.
    try {
      await resumeOtherCollection(stripe, sub.customer, subId);
    } catch (err) {
      logEvent("collection_resume_failed", { row_id: row.id, subscription_id: subId, error: String(err) }, "error");
    }
    return true;
  } catch (err) {
    if (err instanceof StripeError && err.httpStatus >= 400 && err.httpStatus < 500 && err.httpStatus !== 429) {
      logEvent("subscription_cancel_refused", { row_id: row.id, subscription_id: subId, code: err.code ?? null }, "warn");
      return true;
    }
    logEvent("subscription_cancel_retry", { row_id: row.id, subscription_id: subId, error: String(err) }, "error");
    return false;
  }
}

/** Refunds plan_amount_cents of the row's payment, once (Stripe idempotency
 *  key per row), then refund_pending → refunded. `charge_already_refunded`
 *  (the whole charge went back by hand) → refunded; a disputed charge →
 *  disputed; any other failure stays refund_pending, retried every pass.
 *  First (MESITA-5893), with `places`: when the plan's days stand after all
 *  (a grant landed after the refusal), refund_pending → granted and nothing
 *  is refunded; a failed look refunds nothing this pass. */
export async function refundPlan(
  db: PlaceCreateDb,
  stripe: StripeCall,
  row: PlaceCreateRow,
  places?: PlaceDeps,
): Promise<PlaceCreateRow> {
  if (row.status !== "created" || row.plan_status !== "refund_pending") return row;
  const where: Where = { status: "created", plan_status: "refund_pending" };
  if (isSubscriptionRow(row)) {
    // MESITA-6466: the plan's part goes back only once the subscription is
    // cancelled, so it never renews.
    if (!(await cancelRowSubscription(stripe, row))) return row;
  } else if (places?.planDaysStand && row.place_id) {
    let stand: boolean;
    try {
      stand = await places.planDaysStand(row.place_id, planRequestId(row.id));
    } catch (err) {
      logEvent("plan_refund_retry", { row_id: row.id, step: "days_stand", error: String(err) }, "error");
      return row;
    }
    if (stand) {
      const kept = await db.move(row.id, where, { plan_status: "granted", plan_granted_at: nowIso() });
      if (kept) logEvent("plan_refund_cancelled", { row_id: row.id, place_id: row.place_id, why: "days_stand" }, "error");
      return kept ?? (await db.get(row.id)) ?? row;
    }
  }
  const finish = async (patch: Partial<PlaceCreateRow>, event: string, fields: Record<string, unknown> = {}) => {
    const done = await db.move(row.id, where, patch);
    if (done) {
      logEvent(event, { row_id: row.id, ...fields }, patch.plan_status === "disputed" ? "error" : "log");
      return done;
    }
    const now = (await db.get(row.id)) ?? row;
    // Another runner kept the plan while Stripe answered (MESITA-5893: it
    // found the days standing): the guest holds the days and this refund.
    if (now.plan_status === "granted") {
      logEvent("plan_refund_unrecorded_alert", { row_id: row.id, event, plan_amount_cents: row.plan_amount_cents, ...fields }, "error");
    }
    return now;
  };
  if (!row.payment_intent_id && !row.stripe_charge_id) {
    logEvent("plan_refund_failed", { row_id: row.id, error: "no_payment_intent" }, "error");
    return row;
  }
  try {
    const refund = await stripe(
      "POST",
      "refunds",
      {
        ...(row.payment_intent_id ? { payment_intent: row.payment_intent_id } : { charge: row.stripe_charge_id }),
        amount: toStripeAmount(row.plan_amount_cents, row.currency),
        metadata: { mesita_kind: "place_create", row_id: row.id, part: "plan", reason: row.plan_refund_code ?? "" },
      },
      { idempotencyKey: planRefundKey(row.id) },
    );
    const refundId = typeof refund.id === "string" ? refund.id : null;
    return await finish({ plan_status: "refunded", plan_refund_id: refundId, plan_refunded_at: nowIso() }, "plan_refunded", {
      refund_id: refundId,
      amount_cents: row.plan_amount_cents,
    });
  } catch (err) {
    if (err instanceof StripeError && err.code === "charge_already_refunded") {
      return await finish({ plan_status: "refunded", plan_refunded_at: nowIso() }, "plan_refunded", { via: "already_refunded" });
    }
    if (err instanceof StripeError && err.code === "charge_disputed") {
      return await finish({ plan_status: "disputed" }, "plan_disputed");
    }
    logEvent("plan_refund_retry", { row_id: row.id, temporary: isTemporaryStripeError(err), error: String(err) }, "error");
    return row;
  }
}

// ── Refunds ──────────────────────────────────────────────────────────────

/** A Stripe failure worth retrying: rate limits, 5xx, the network. */
function isTemporaryStripeError(err: unknown): boolean {
  if (!(err instanceof StripeError)) return true;
  return err.httpStatus >= 500 || err.httpStatus === 429 || err.type === "api_error" ||
    err.code === "lock_timeout" || err.code === "rate_limit";
}

/** Refunds a refund_pending row in full, once (Stripe idempotency key per
 *  row). `charge_already_refunded` → refunded; a disputed charge → disputed;
 *  any other failure stays refund_pending with the count, retried every pass. */
export async function refundRow(db: PlaceCreateDb, stripe: StripeCall, row: PlaceCreateRow): Promise<PlaceCreateRow> {
  if (row.status !== "refund_pending") return row;
  // The payment goes back: its partner commission is void before any
  // transfer (MESITA-5768), or taken back in full if it was already
  // transferred (MESITA-5786: commissionStep's void stage reverses it, or
  // leaves it owed off the partner's next commissions).
  await stepCommission(db, stripe, row);
  const failed = async (error: string, temporary: boolean): Promise<PlaceCreateRow> => {
    const count = row.refund_attempts + 1;
    const moved = await db.move(row.id, { status: "refund_pending", refund_attempts: row.refund_attempts }, {
      refund_attempts: count,
    });
    if (count >= REFUND_ALERT_AT) {
      logEvent("refund_failed", { row_id: row.id, refund_attempts: count, temporary, error }, "error");
    } else {
      logEvent("refund_retry", { row_id: row.id, refund_attempts: count, temporary, error });
    }
    return moved ?? (await db.get(row.id)) ?? row;
  };
  if (!row.payment_intent_id && !row.stripe_charge_id) return await failed("no_payment_intent", false);
  // MESITA-6466: a subscription add refunded in full (the place was already
  // there, or could not be made) never renews: cancelled first.
  if (!(await cancelRowSubscription(stripe, row))) return await failed("subscription_cancel_failed", true);
  try {
    const refund = await stripe(
      "POST",
      "refunds",
      {
        ...(row.payment_intent_id ? { payment_intent: row.payment_intent_id } : { charge: row.stripe_charge_id }),
        metadata: { mesita_kind: "place_create", row_id: row.id, reason: row.refund_reason ?? "" },
      },
      { idempotencyKey: refundKey(row.id) },
    );
    const done = await db.move(row.id, { status: "refund_pending" }, {
      status: "refunded",
      stripe_refund_id: typeof refund.id === "string" ? refund.id : null,
      refunded_at: nowIso(),
    });
    if (done) logEvent("refunded", { row_id: row.id, refund_id: refund.id ?? null, reason: row.refund_reason });
    return done ?? (await db.get(row.id)) ?? row;
  } catch (err) {
    if (err instanceof StripeError && err.code === "charge_already_refunded") {
      const done = await db.move(row.id, { status: "refund_pending" }, { status: "refunded", refunded_at: nowIso() });
      if (done) logEvent("refunded", { row_id: row.id, via: "already_refunded" });
      return done ?? (await db.get(row.id)) ?? row;
    }
    if (err instanceof StripeError && err.code === "charge_disputed") {
      const done = await db.move(row.id, { status: "refund_pending" }, { status: "disputed" });
      if (done) logEvent("disputed", { row_id: row.id }, "error");
      return done ?? (await db.get(row.id)) ?? row;
    }
    return await failed(String(err), isTemporaryStripeError(err));
  }
}

/** The statuses a refund or a dispute made in Stripe may stamp over. open
 *  and creating are a runner's (the caller retries once it let go);
 *  refund_pending is refundRow's own refund on its way, though a dispute
 *  ends it; a dispute also lands on a refunded row. */
export const PLACE_CREATE_STAMP_FROM: Record<"refunded" | "disputed", readonly PlaceCreateStatus[]> = {
  refunded: ["paid", "created"],
  disputed: ["paid", "created", "refund_pending", "refunded"],
};

/** `row.status` → refunded | disputed, one conditional UPDATE; null when the
 *  row had moved. A paid row stamped here is never created; a created
 *  place stays. */
export function stampFromStripe(db: PlaceCreateDb, row: PlaceCreateRow, to: "refunded" | "disputed") {
  const patch: Partial<PlaceCreateRow> = to === "refunded"
    ? { status: "refunded", refund_reason: row.refund_reason ?? REFUNDED_IN_STRIPE, refunded_at: nowIso() }
    : { status: "disputed" };
  return db.move(row.id, { status: row.status }, patch);
}

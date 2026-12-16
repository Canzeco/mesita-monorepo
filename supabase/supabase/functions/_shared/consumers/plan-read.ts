// consumer-plan-get's work past the door and the body read (MESITA-5448):
// Me › Plan's answer, synced from Stripe first when a Pro is on file.

import { failWithRequestId, json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { boostLivemode, boostStripeKey, StripeError, stripeClient } from "../integrations/stripe/stripe.ts";
import {
  effectivePlan,
  mayAdopt,
  needsRefresh,
  PLAN_COLUMNS,
  type PlanRow,
  PRO_CURRENCY,
  PRO_PRICE_CENTS,
  readSubscription,
  reservationsThisMonth,
  sessionOutcome,
  subscriptionOfSession,
  syncPlan,
} from "./guest-plan.ts";
import { monthlyReservationCap } from "../reservations/reservation-cap.ts";
import { planFlags } from "../reservations/plan-flags.ts";
import { DEFAULT_ZONE, zoneMonthStart } from "../core/local-time.ts";

/** The parsed body: `rawSession` as sent, `sessionId` only when it is a Checkout id. */
type PlanReadInput = { rawSession: unknown; sessionId: string | null; light: boolean };

/** The plan, this month's count against its cap, and Pro's price. */
export async function readPlan(ctx: UserRequest, input: PlanReadInput): Promise<Response> {
  const { admin, user } = ctx;
  const { rawSession, sessionId, light } = input;

  const { data, error } = await admin.from("consumers").select(PLAN_COLUMNS).eq("id", user.id).maybeSingle();
  if (error) return failWithRequestId("consumer-plan-get", "Couldn't load your plan. Try again.", error.message);
  let row = (data ?? null) as PlanRow | null;
  if (!row) return json({ ok: false, code: "no_account", error: "Sign in to see your plan." }, 404);

  const key = boostStripeKey();
  const livemode = boostLivemode();
  let confirmed: "paid" | "pending" | "failed" | undefined;
  // A `plan=` value that is no Checkout id can never be paid.
  if (typeof rawSession === "string" && rawSession !== "" && !sessionId) confirmed = "failed";

  if (key && (!light || sessionId || needsRefresh(row, Date.now(), livemode))) {
    const stripe = stripeClient(key);
    try {
      let subId = typeof row.plan_stripe_subscription === "string" ? row.plan_stripe_subscription : null;
      if (sessionId) {
        let session: Record<string, unknown> | null = null;
        try {
          session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`);
        } catch (err) {
          // Not a session of this Stripe account: nothing to wait for.
          if (!(err instanceof StripeError) || err.httpStatus !== 404) throw err;
        }
        const fromSession = session ? subscriptionOfSession(session, user.id) : null;
        const sub = fromSession ? await stripe("GET", `subscriptions/${encodeURIComponent(fromSession)}`) : null;
        const outcome = session ? sessionOutcome(session, user.id, sub, Date.now()) : "failed";
        let adopted = false;
        if (fromSession && sub && mayAdopt(row, fromSession, readSubscription(sub, Date.now()))) {
          row = await syncPlan(admin, stripe, user.id, fromSession, livemode);
          adopted = true;
        }
        // "paid" only once the row says so.
        confirmed = outcome === "paid" && effectivePlan(row, Date.now(), livemode) !== "premium" ? "pending" : outcome;
        if (adopted) subId = null;
      }
      if (subId && row.plan_livemode === livemode) {
        row = await syncPlan(admin, stripe, user.id, subId, livemode);
      }
    } catch (err) {
      // The page still reads; the stored answer stands until the next open.
      console.error("[consumer-plan-get] sync_failed", JSON.stringify({ consumer_id: user.id, error: String(err) }));
    }
  }

  const now = Date.now();
  const plan = effectivePlan(row, now, livemode);
  const granted = plan === "premium" && !row.plan_stripe_subscription;
  let used: number;
  let cap: number | null;
  try {
    [used, cap] = await Promise.all([
      reservationsThisMonth(admin, user.id, zoneMonthStart(new Date(now), DEFAULT_ZONE).toISOString()),
      monthlyReservationCap(admin, row),
    ]);
  } catch (err) {
    return failWithRequestId("consumer-plan-get", "Couldn't load your plan. Try again.", err);
  }

  // The testing switch, read as consumer-reservation-create reads it
  // (_shared/reservations/plan-flags.ts). A failed read leaves both flags out.
  const { data: settingsRow, error: settingsError } = await admin
    .from("app_config")
    .select("reservations_config")
    .eq("id", 1)
    .maybeSingle();
  const flags = planFlags(row, cap, settingsRow?.reservations_config, !!settingsError);

  return json({
    ok: true,
    plan,
    granted,
    // No cap answers 0 with cap_lifted: phone builds need a number here.
    cap: cap ?? 0,
    used,
    price_cents: PRO_PRICE_CENTS,
    currency: PRO_CURRENCY,
    paid_until: plan === "premium" && !granted ? row.plan_paid_until ?? null : null,
    cancel_at_period_end: plan === "premium" && !granted && row.plan_cancel_at_period_end === true,
    ...(flags ?? {}),
    ...(confirmed ? { confirmed } : {}),
  });
}

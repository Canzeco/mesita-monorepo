// consumer-plan-start's work past the door and the body check
// (MESITA-5448): Pro's Stripe Checkout, never sold twice, or the renewal back.
// consumer-plan-cancel's work past the door (MESITA-7832): the renewal stopped.

import { failWithRequestId, json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { ensureCustomer } from "./stripe-customer.ts";
import { effectivePlan, findBlockingSubscription, PLAN_COLUMNS, type PlanRow, planCheckoutParams, syncPlan } from "./guest-plan.ts";

/** The Checkout url, the resumed renewal, or the refusal; `returnUrl` is already a Mesita address. */
export async function startPlan(ctx: UserRequest, input: { returnUrl: string }): Promise<Response> {
  const { admin, user } = ctx;
  const { returnUrl } = input;

  const key = boostStripeKey();
  if (!key) return json({ ok: false, code: "stripe_unavailable", error: "Payments are not available right now." }, 503);
  const stripe = stripeClient(key);
  const livemode = boostLivemode();

  const { data, error } = await admin.from("consumers").select(PLAN_COLUMNS).eq("id", user.id).maybeSingle();
  if (error) return json({ ok: false, error: error.message }, 500);
  let row = (data ?? null) as PlanRow | null;
  if (!row) return json({ ok: false, code: "no_account", error: "Sign in to change your plan." }, 404);

  try {
    const subId = typeof row.plan_stripe_subscription === "string" && row.plan_livemode === livemode
      ? row.plan_stripe_subscription
      : null;
    if (subId) row = await syncPlan(admin, stripe, user.id, subId, livemode);

    let customer: string | null = null;
    if (effectivePlan(row, Date.now(), livemode) !== "premium") {
      customer = await ensureCustomer(admin, stripe, user.id, user.email ?? null, livemode);
      const found = await findBlockingSubscription(stripe, customer, user.id);
      if (found?.active) {
        row = await syncPlan(admin, stripe, user.id, found.id, livemode);
      } else if (found?.payUrl) {
        // On file, so paying the invoice shows on the next open of Me › Plan.
        await syncPlan(admin, stripe, user.id, found.id, livemode);
        return json({ ok: true, url: found.payUrl });
      }
      if (found && effectivePlan(row, Date.now(), livemode) !== "premium") {
        return json({ ok: false, code: "payment_pending", error: "Your last payment is still processing. Check back in a minute." }, 409);
      }
    }

    if (customer === null || effectivePlan(row, Date.now(), livemode) === "premium") {
      const liveSub = typeof row.plan_stripe_subscription === "string" ? row.plan_stripe_subscription : null;
      if (liveSub && row.plan_cancel_at_period_end === true) {
        await stripe("POST", `subscriptions/${encodeURIComponent(liveSub)}`, { cancel_at_period_end: false });
        await syncPlan(admin, stripe, user.id, liveSub, livemode);
        return json({ ok: true, resumed: true });
      }
      return json({ ok: false, code: "already_pro", error: "You're already on Mesita One." }, 409);
    }

    const session = await stripe(
      "POST",
      "checkout/sessions",
      planCheckoutParams({ customer, consumerId: user.id, returnUrl, nowSec: Math.floor(Date.now() / 1000) }),
    );
    if (typeof session.url !== "string") throw new Error("checkout: no url");
    return json({ ok: true, url: session.url });
  } catch (err) {
    const requestId = crypto.randomUUID();
    console.error("[consumer-plan-start] checkout_failed", JSON.stringify({ request_id: requestId, consumer_id: user.id, error: String(err) }));
    return json({ ok: false, error: "Couldn't open checkout. Try again.", request_id: requestId }, 502);
  }
}

/** Mesita One stops renewing: the paid month runs out, nothing is refunded. */
export async function cancelPlan(ctx: UserRequest): Promise<Response> {
  const { admin, user } = ctx;

  const key = boostStripeKey();
  if (!key) return json({ ok: false, code: "stripe_unavailable", error: "Payments are not available right now." }, 503);
  const stripe = stripeClient(key);
  const livemode = boostLivemode();

  const { data, error } = await admin.from("consumers").select(PLAN_COLUMNS).eq("id", user.id).maybeSingle();
  if (error) return failWithRequestId("consumer-plan-cancel", "Couldn't cancel. Try again.", error.message, { consumer_id: user.id });
  const row = (data ?? null) as PlanRow | null;
  const subId = row && typeof row.plan_stripe_subscription === "string" && row.plan_livemode === livemode
    ? row.plan_stripe_subscription
    : null;
  if (!subId) return json({ ok: false, code: "not_subscribed", error: "You're not paying for Mesita One." });

  try {
    await stripe("POST", `subscriptions/${encodeURIComponent(subId)}`, { cancel_at_period_end: true });
    const fresh = await syncPlan(admin, stripe, user.id, subId, livemode);
    return json({ ok: true, paid_until: fresh.plan_paid_until ?? null });
  } catch (err) {
    const requestId = crypto.randomUUID();
    console.error("[consumer-plan-cancel] cancel_failed", JSON.stringify({ request_id: requestId, consumer_id: user.id, error: String(err) }));
    return json({ ok: false, error: "Couldn't cancel. Try again.", request_id: requestId }, 502);
  }
}

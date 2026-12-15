// Supabase Edge Function — webhook-stripe-platform-event
//
// MESITA-5672: Stripe's webhook for Mesita's OWN account (the Connect
// webhook, webhook-stripe-event, hears the places' accounts). Stripe posts
// here what happened to a paid place add or an Upgrade pack:
// checkout.session.completed, checkout.session.expired, charge.refunded,
// charge.dispute.created (each also takes a partner's commission back,
// MESITA-5786) and charge.dispute.closed (a won dispute is logged for Pato); and, for a voucher charge's fee (an ApplicationFee
// lives on Mesita's account), application_fee.refunded (MESITA-5839) and
// application_fee.created (MESITA-5888), run with the payments universe's
// key and mode; and Premier as a yearly subscription (MESITA-6463,
// _shared/premier/subscription-events.ts): checkout.session.completed /
// expired of a premier_subscription Checkout, customer.subscription.updated /
// deleted, invoice.paid / payment_failed, and a refund or dispute on a
// subscription invoice's charge. The signature on the raw body with
// STRIPE_PLATFORM_WEBHOOK_SECRET is the gate (verify_jwt = false: Stripe
// holds no Supabase JWT; never requireInternalCaller).
//
// Answers by failure class (_shared/premier/platform-events.ts decides, with
// platform-charge-events.ts and platform-fee-events.ts for their events):
//   405 · 413 body_too_large · 503 not_configured (no secret, or no Stripe
//   key) · 400 bad_signature · 400 stale_event · 400 (not an event) ·
//   200 {ok:true, ignored: livemode | unhandled | replay | not_mesita |
//   unknown_row | dispute_unmatched | fee_shape | unknown_account |
//   charge_unreadable | fee_unmatched | no_marked_row | no_rows} ·
//   200 {ok:true, kind, outcome} (premier_subscription answers that are not a
//   clean success also carry error_code / error_detail, stored on the event
//   row: metadata_mismatch · unknown_row · subscription_mismatch ·
//   refunded_duplicate) ·
//   500 settle_failed (the event row is deleted, so Stripe retries)
//
// Until Pato creates the endpoint on Mesita's account and sets the secret
// (MESITA-5691), this door answers 503 and does nothing: the guest's return
// and the two crons (cron-place-creates-sync, cron-premier-sync) settle
// everything, and stay as the net after.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { adminClient, readEFEnv } from "../_shared/core/auth.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { MAX_BODY_BYTES } from "../_shared/wallet/connect-event-signature.ts";
import { boostLivemode, boostStripeKey, paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { supabasePlaceCreateDb, supabasePlaceDeps } from "../_shared/places/place-create-payment.ts";
import { handlePlatformEvent, receivePlatformEvent } from "../_shared/premier/platform-events.ts";

serveJson("webhook-stripe-platform-event", async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const envRes = readEFEnv();
  if (!envRes.ok) return envRes.response;

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return json({ ok: false, code: "body_too_large", error: "Body over 64 KB" }, 413);
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
    return json({ ok: false, code: "body_too_large", error: "Body over 64 KB" }, 413);
  }

  const answer = await receivePlatformEvent(
    {
      raw,
      signature: req.headers.get("stripe-signature"),
      secret: (Deno.env.get("STRIPE_PLATFORM_WEBHOOK_SECRET") ?? "").trim(),
      nowSec: Math.floor(Date.now() / 1000),
    },
    async (event) => {
      const key = boostStripeKey();
      if (!key) return { status: 503, body: { ok: false, code: "not_configured", error: "Stripe isn't set up on this server" } };
      const admin = adminClient(envRes.env);
      const paymentsKey = paymentsStripeKey();
      return await handlePlatformEvent(
        {
          admin,
          stripe: stripeClient(key),
          livemode: boostLivemode(),
          nowMs: Date.now(),
          placeDb: supabasePlaceCreateDb(admin),
          places: supabasePlaceDeps(admin),
          background: runInBackground,
          payments: paymentsKey ? { stripe: stripeClient(paymentsKey), livemode: paymentsLivemode() } : null,
        },
        event,
      );
    },
  );
  return json(answer.body, answer.status);
});

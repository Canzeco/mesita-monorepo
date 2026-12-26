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
// key and mode. Premier's yearly subscriptions are gone (MESITA-7314): their
// customer.subscription.* and invoice.* events answer ignored unhandled.
// The signature on the raw body with
// STRIPE_PLATFORM_WEBHOOK_SECRET is the gate (verify_jwt = false: Stripe
// holds no Supabase JWT; never requireInternalCaller).
//
// Answers by failure class, in the order this door checks
// (_shared/premier/platform-events.ts decides the ones after the gate, with
// platform-charge-events.ts and platform-fee-events.ts for their events):
//   405 · 413 body_too_large · 503 not_configured (no secret) ·
//   400 bad_signature · 400 stale_event · 400 (bad JSON, not an event) ·
//   503 not_configured (no Stripe key) ·
//   200 {ok:true, ignored: livemode | unhandled | replay | not_mesita |
//   unknown_row | dispute_unmatched | fee_shape | unknown_account |
//   charge_unreadable | fee_unmatched | no_marked_row | no_rows} ·
//   200 {ok:true, kind, outcome} ·
//   409 replay_in_progress (the same event is being worked now) ·
//   500 settle_failed (the event row stays, unprocessed, with last_error, so
//   Stripe's retry runs the work again: _shared/premier/platform-event-once.ts)
//
// MESITA-7718: application_fee.refunded on a SPECIAL voucher's charge. The fee
// on that charge is Mesita's share; what Stripe says came back of it (the
// ApplicationFee's cumulative amount_refunded, this row's part) also clears
// what the place is owed back after a refund or a lost dispute
// (special_fee_refunded_apply: once per event id, never more than is owed).
// The answer then carries `special`, one entry per Special purchase. A
// purchase that function does not know is still a 200, with a log line; a
// write that fails is the 500 below, so Stripe delivers the event again.
//   Example event (Stripe's body, signed):
//     { "id": "evt_1Q…", "type": "application_fee.refunded", "livemode": false,
//       "data": { "object": { "id": "fee_1Q…", "account": "acct_1Q…", "charge": "ch_3Q…", "amount": 18000, "amount_refunded": 18000 } } }
//   Example response:
//     { "ok": true, "kind": "voucher_fee", "purchase_id": "0f2f4f1e-6a0e-4d0b-8c53-2b1d5a7e9c33", "outcome": "fee_returned",
//       "fee_returned_cents": 18000, "special": [{ "purchase_id": "0f2f4f1e-6a0e-4d0b-8c53-2b1d5a7e9c33", "outcome": "applied", "applied_cents": 18000 }] }
//
// With the secret unset (MESITA-5691) this door answers 503 and does nothing.
// The guest's return and the two crons (cron-place-creates-sync,
// cron-premier-sync) settle what an event missed, and stay as the net under
// it.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readTextCapped, serveJson } from "../_shared/core/http.ts";
import { adminClient, readEFEnv } from "../_shared/core/auth.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { MAX_BODY_BYTES } from "../_shared/wallet/connect-event-signature.ts";
import { boostLivemode, boostStripeKey, paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { supabasePlaceCreateDb, supabasePlaceDeps } from "../_shared/places/place-create-store.ts";
import { handlePlatformEvent, receivePlatformEvent } from "../_shared/premier/platform-events.ts";

serveJson("webhook-stripe-platform-event", async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const envRes = readEFEnv();
  if (!envRes.ok) return envRes.response;

  const raw = await readTextCapped(req, MAX_BODY_BYTES);
  if (raw === null) return json({ ok: false, code: "body_too_large", error: "Body over 64 KB" }, 413);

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

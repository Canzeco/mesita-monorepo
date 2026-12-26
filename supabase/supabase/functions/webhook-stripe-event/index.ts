// Supabase Edge Function — webhook-stripe-event
//
// MESITA-3305 (W2b): Stripe's Connect webhook, the primary settlement path
// for the money ledger. Stripe posts the events of every connected account
// here (checkout.session.completed, checkout.session.expired,
// charge.refunded, account.updated, and payment_intent.
// succeeded / canceled / payment_failed for an in-app card part; a PI
// without Mesita's metadata is 200 ignored not_mesita); the signature on the raw body with
// STRIPE_CONNECT_WEBHOOK_SECRET is the gate (verify_jwt = false: Stripe holds
// no Supabase JWT; never requireInternalCaller). The `stripe` actor is in
// Rules §2's closed caller set.
//
// Answers by failure class, in the order this door checks (connect-events.ts
// decides the ones after the gate):
//   405 (not POST) · 503 not_configured (no secret) · 413 body_too_large
//   (over 64 KB) · 400 bad_signature · 400 stale_event (signed over 5
//   minutes ago) · 400 (bad JSON, not an event) · 503 not_configured (no
//   payments Stripe key) ·
//   200 {ok:true, ignored: unknown_account | livemode | replay | unhandled} ·
//   200 {ok:true, outcome} · 409 replay_in_progress (the same event is being
//   worked now) · 500 settle_failed (an RPC or database failure:
//   the event row is deleted, so Stripe retries and the work runs)
// Every log line carries event.id and event.account.
//
// With the secret unset this door answers 503 and does nothing. The cron and
// the wallet read settle what an event missed, and stay as the net under it.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readTextCapped, serveJson } from "../_shared/core/http.ts";
import { adminClient, readEFEnv } from "../_shared/core/auth.ts";
import { handleConnectEvent } from "../_shared/wallet/connect-events.ts";
import { isConnectEvent } from "../_shared/wallet/connect-event-shape.ts";
import { MAX_BODY_BYTES, receiveStripeEvent } from "../_shared/wallet/connect-event-signature.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";

serveJson("webhook-stripe-event", async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const envRes = readEFEnv();
  if (!envRes.ok) return envRes.response;
  // This door answers an unset secret before it reads the body (the other
  // two Stripe doors answer 413 first), so the check stays here; the shared
  // gate's own secret check never fires for it.
  const secret = (Deno.env.get("STRIPE_CONNECT_WEBHOOK_SECRET") ?? "").trim();
  if (!secret) {
    console.error("[webhook-stripe-event] not_configured");
    return json({ ok: false, code: "not_configured", error: "STRIPE_CONNECT_WEBHOOK_SECRET is not set" }, 503);
  }

  const raw = await readTextCapped(req, MAX_BODY_BYTES);
  if (raw === null) return json({ ok: false, code: "body_too_large", error: "Body over 64 KB" }, 413);

  const answer = await receiveStripeEvent(
    { raw, signature: req.headers.get("stripe-signature"), secret, nowSec: Math.floor(Date.now() / 1000) },
    {
      secretName: "STRIPE_CONNECT_WEBHOOK_SECRET",
      logTag: "[webhook-stripe-event]",
      logNotConfigured: true,
      isEvent: isConnectEvent,
      notEventError: "Not a Stripe event",
    },
    async (event) => {
      const key = paymentsStripeKey();
      if (!key) return { status: 503, body: { ok: false, code: "not_configured", error: "Stripe isn't set up on this server" } };
      return await handleConnectEvent({ admin: adminClient(envRes.env), stripe: stripeClient(key), livemode: paymentsLivemode() }, event);
    },
  );
  return json(answer.body, answer.status);
});

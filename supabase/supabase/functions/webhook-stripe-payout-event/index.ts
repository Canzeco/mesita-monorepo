// Supabase Edge Function — webhook-stripe-payout-event
//
// MESITA-7129: Stripe's events about payouts to people and the people paid
// (Global Payouts, Stripe's v2 API). They are "thin" events: they need an
// event destination of their own, so they cannot come through
// webhook-stripe-platform-event. The signature on the raw body with
// STRIPE_PAYOUTS_WEBHOOK_SECRET is the gate (verify_jwt = false: Stripe holds
// no Supabase JWT; never requireInternalCaller).
//
// _shared/payouts/events.ts decides and lists the answers. Until Pato creates
// the destination and sets the secret, this door answers 503 and does nothing;
// while global_payouts is off, a signed event answers 404 not_available.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readTextCapped, serveJson } from "../_shared/core/http.ts";
import { adminClient, readEFEnv } from "../_shared/core/auth.ts";
import { handlePayoutEvent, receivePayoutEvent } from "../_shared/payouts/events.ts";
import { payoutDeps } from "../_shared/payouts/payee.ts";
import { MAX_BODY_BYTES } from "../_shared/wallet/connect-event-signature.ts";

serveJson("webhook-stripe-payout-event", async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const envRes = readEFEnv();
  if (!envRes.ok) return envRes.response;

  const raw = await readTextCapped(req, MAX_BODY_BYTES);
  if (raw === null) return json({ ok: false, code: "body_too_large", error: "Body over 64 KB" }, 413);

  const answer = await receivePayoutEvent(
    {
      raw,
      signature: req.headers.get("stripe-signature"),
      secret: (Deno.env.get("STRIPE_PAYOUTS_WEBHOOK_SECRET") ?? "").trim(),
      nowSec: Math.floor(Date.now() / 1000),
    },
    (event) => handlePayoutEvent(payoutDeps(adminClient(envRes.env)), event, Date.now()),
  );
  return json(answer.body, answer.status);
});

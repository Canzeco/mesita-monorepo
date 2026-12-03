// Supabase Edge Function — consumer-web-start-place-create
//
// MESITA-5180: a signed-in guest pays to add a NEW place to Mesita (US$1 by
// default, Configurations › Creation). Checks in order: signed in (no
// anonymous guest), the input, "guests may add places" (create_on_open), a
// place Mesita already holds (opens it free, no row), charging on (else
// `free_mode`: the free create still serves), ten starts per hour per address
// across accounts, then the ledger row (≤ 3 open per guest, one per place)
// and a Stripe Checkout `payment` on Mesita's own account, card only. Nothing
// is created here: consumer-web-get-place-create (Checkout's return) or
// supabase-cron-sync-place-creates creates once Stripe says paid
// (_shared/places/place-create-payment.ts owns every move).
//
// Body: { google_place_id: string, name?: string, return_url: string }
// Response (HTTP 200 unless noted):
//   { ok: true, exists: true, place: { id, slug } }
//   { ok: true, url, row_id, amount_cents, currency: "usd" }
//   { ok: false, code: "free_mode" | "sign_in" | "create_off" | "too_many_open"
//                    | "slow_down" | "invalid", error }
//   503 { ok: false, code: "stripe_unavailable", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { ensureCustomer } from "../_shared/premier/boost-writes.ts";
import { loadEnrichmentConfig } from "../_shared/enrich/enrichment-config.ts";
import {
  clientIp,
  ipKeyOf,
  startPlaceCreate,
  supabasePlaceCreateDb,
  supabasePlaceDeps,
} from "../_shared/places/place-create-payment.ts";

serveJson("consumer-web-start-place-create", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, env } = ctx;
  if (user.raw?.is_anonymous === true) {
    return json({ ok: false, code: "sign_in", error: "Sign in to add places to Mesita." });
  }

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const googlePlaceId = typeof body.google_place_id === "string" ? body.google_place_id.trim() : "";
  const returnUrl = typeof body.return_url === "string" ? body.return_url : "";
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 300) : null;
  if (!googlePlaceId || googlePlaceId.length > 512) {
    return json({ ok: false, code: "invalid", error: "google_place_id is required" });
  }
  if (!isAllowedReturnUrl(returnUrl)) {
    return json({ ok: false, code: "invalid", error: "return_url is not a Mesita address" });
  }

  const config = await loadEnrichmentConfig(admin);
  const key = boostStripeKey();
  const stripe = key ? stripeClient(key) : null;
  const livemode = boostLivemode();
  const answer = await startPlaceCreate({
    db: supabasePlaceCreateDb(admin),
    places: supabasePlaceDeps(admin),
    stripe,
    livemode,
    ensureCustomer: () => {
      if (!stripe) throw new Error("stripe_unavailable");
      return ensureCustomer(admin, stripe, user.id, user.email ?? null, livemode);
    },
    config: {
      createOnOpen: config.enrichCreateOnOpenConsumer,
      paid: config.enrichConsumerCreatePaid,
      priceCents: config.enrichConsumerCreatePriceCents,
      startsPerIpHour: config.enrichConsumerCreateStartsPerIpHour,
    },
    ipKey: await ipKeyOf(env.serviceKey, clientIp(req.headers)),
    nowMs: Date.now(),
  }, { consumerId: user.id, googlePlaceId, name, returnUrl });
  return json(answer.body, answer.status);
});

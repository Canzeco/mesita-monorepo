// Supabase Edge Function — business-premier-start
//
// MESITA-5733: the owner buys, upgrades or renews the place's Premier plan
// from the Business Console's Premier page. Behind genesis_premier_plans.
// Google sign-in only (the Business door); an owner who signs in by phone
// buys from the place page in the app (consumer-premier-refill-start), under
// the same rule.
//
// The same start as the guest's door (_shared/premier/refill-checkout.ts,
// startRefill): the server names the purchase (new, upgrade for the
// difference, renew) and its amount, refuses what the place cannot take, and
// opens one Stripe Checkout `payment` on Mesita's own account. The purchase
// row's consumer_id is the owner. No subscription, no invoice, no automatic
// renewal. Nothing is granted here: the days land when business-premier-get
// (Checkout's return, `session_id`), consumer-premier-refill-get, Stripe's
// webhook or cron-premier-sync sees the Checkout paid.
//
// Body: { place_id: uuid, tier: 1 | 2, return_url: string, partner_code?: string }
//   return_url is the place's Premier page: https://<host>.mesita.ai/places/<place_id>/premier
// Response: { ok: true, url: string, notice?: string, resumed?: true }
//         | { ok: false, code: "not_found" | "archived" | "unlisted" | "paid_higher" | "cap_reached"
//                              | "downgrade" | "no_pro", error }   (HTTP 200)
//         | 400 { ok: false, code: "place_invalid" | "tier_invalid" | "return_url_invalid", error }
//         | 403 { ok: false, code: "owner_only", error }   (an editor, or no seat at the place)
//         | 403 { ok: false, code: "google_only", error }
//         | 404 { ok: false, code: "not_available", error } (genesis_premier_plans off)
//         | 409 { ok: false, code: "in_progress", error }
//         | 503 { ok: false, code: "stripe_unavailable", error }
//
// partner_code?: string (MESITA-5752, behind genesis_partners): a partner's
// code takes 10% off the amount the server named, rounded half up, checked
// again here (the place's own owner's code is own_code). Refused:
// { ok: false, code: "not_found" | "expired" | "own_code", error, message: { en, es } },
// no purchase, no Checkout. Applied: the answer adds partner_code, list_cents,
// discount_cents. Flag off: a sent code is refused with partner_codes_off.
// A discounted amount under Stripe's minimum: { ok: false, code: "below_minimum" }.
//
// MESITA-6462, behind the `premier_subscriptions` flag (off until the webhook
// handlers, MESITA-6463, land): on, this door sells Premier as a yearly Stripe
// subscription instead (_shared/premier/subscription-checkout.ts): a
// pending_checkout reservation in premier_subscriptions first, then a Checkout
// in mode subscription with the stored yearly Price. Body adds price_key?
// ("default" only). Answers { ok: true, url, mode: "subscription", flow_id,
// expires_at, resumed? } or, Pro → Max for the owner who pays,
// { ok: true, upgraded, pending, url? }; refusals 400 price_key_not_default ·
// 403 owner_only · 409 premier_already_active (retry_after?) ·
// 409 premier_pack_active (ends_at) · 409 upgrade_blocked_past_due ·
// 502 checkout_create_failed (retryable, flow_id) · 503 not_configured
// (env_var) · 503 prices_unavailable · partner_codes_off (HTTP 200).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { startOwnerRefill } from "../_shared/premier/refill-checkout.ts";

serveJson("business-premier-start", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await startOwnerRefill(ctx, bodyRes.body);
});

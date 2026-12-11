// Supabase Edge Function — consumer-premier-refill-start
//
// MESITA-3168: a signed-in guest buys an Upgrade pack for a place (one year
// of Mesita Pro for US$99 or of Mesita Max for US$999, MESITA-3919). Anyone may
// sponsor a place nobody has claimed; a claimed place sells only to its owner
// (MESITA-5668). The checks run first (premier_refill_check, the same refusals
// premier_add_days would answer, then the owner rule); then a purchase row and a Stripe Checkout `payment`, card only.
// Nothing is granted here: the days land when consumer-premier-refill-get
// (Checkout's return) or cron-premier-sync sees the Checkout paid.
//
// Body: { place_id: uuid, tier: 1 | 2, return_url: string, partner_code?: string }
// Response: { ok: true, url: string, notice?: string }
//         | { ok: false, code: "not_found" | "archived" | "unlisted" | "paid_higher"
//                              | "cap_reached", error }  (HTTP 200)
//         | 403 { ok: false, code: "owner_only", error }  (claimed, caller is not the owner)
//         | 503 { ok: false, code: "stripe_unavailable", error }
// `notice`: the place already runs at or above the tier ("This place
// already has Mesita Max; your Upgrade keeps Mesita Max until Dec 3").
//
// With genesis_premier_plans on (MESITA-5703) the server names the purchase
// from the place's days; the body stays { place_id, tier, return_url }, never
// a price or a kind. new: no days of the plan, full price. renew: the same
// plan runs, full price, the year queued behind it. upgrade: Pro days left
// and tier 2, premier_upgrade_quote's amount for the difference, the end
// date unchanged (notice: "Mesita Pro becomes Mesita Max until Dec 3; you pay
// only the difference"). Pro while Max runs: code "downgrade". One open
// purchase per place and tier: the same guest's open Checkout is answered
// again ({ ok: true, url, resumed: true }); another's is
// 409 { ok: false, code: "in_progress", error }. A quote that cannot be made
// (the Pro days ended) answers code "no_pro".
//
// partner_code?: string (MESITA-5752, behind genesis_partners): a partner's
// code takes 20% off the amount the server named, rounded half up, checked
// again here (the place's own owner's code is own_code). Refused:
// { ok: false, code: "not_found" | "expired" | "own_code", error, message: { en, es } },
// no purchase, no Checkout. Applied: the answer adds partner_code, list_cents,
// discount_cents. Flag off: a sent code is refused with partner_codes_off.
// A discounted amount under Stripe's minimum: { ok: false, code: "below_minimum" }.
//
// Stripe stays in test mode until Pato flips STRIPE_MODE and STRIPE_ALLOW_LIVE.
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
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { parseRefillStart } from "../_shared/premier/premier-purchase.ts";
import { startRefill } from "../_shared/premier/refill-checkout.ts";

serveJson("consumer-premier-refill-start", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const parsed = parseRefillStart(bodyRes.body);
  if (!parsed.ok) return json({ ok: false, code: parsed.code, error: parsed.error }, 400);
  return await startRefill(ctx, parsed.start);
});

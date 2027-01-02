// Supabase Edge Function — consumer-premier-refill-start
//
// MESITA-3168: a signed-in guest buys an Upgrade pack for a place (one year
// of Premier at Admin › Pricing's price). Anyone may buy for any place,
// claimed or not (MESITA-6931; MESITA-5668's owner-only rule is gone). The
// checks run first (premier_refill_check, the same refusals premier_add_days
// would answer); then a purchase row and a Stripe Checkout `payment`, card only.
// Nothing is granted here: the days land when consumer-premier-refill-get
// (Checkout's return) or cron-premier-sync sees the Checkout paid.
//
// Body: { place_id: uuid, tier: 1, return_url: string }
// Response: { ok: true, url: string, notice?: string }
//         | { ok: false, code: "not_found" | "archived" | "unlisted" | "paid_higher"
//                              | "cap_reached", error }  (HTTP 200)
//         | 400 { ok: false, code: "place_invalid" | "tier_invalid"
//                                  | "return_url_invalid", error }
//         | 503 { ok: false, code: "stripe_unavailable", error }
// Premier is the one plan (MESITA-6696): any tier but 1 is 400 tier_invalid.
// `notice`: the place already has Premier ("This place already has Mesita
// Premier; your Upgrade keeps Mesita Premier until Dec 3").
//
// With genesis_premier_plans on (MESITA-5703) the server names the purchase
// from the place's days; the body stays { place_id, tier, return_url }, never
// a price or a kind. new: no days running, full price. renew: Premier runs,
// full price, the year queued behind it. One open
// purchase per place: the same guest's open Checkout is answered
// again ({ ok: true, url, resumed: true }); another's is
// 409 { ok: false, code: "in_progress", error }.
//
// Stripe stays in test mode until Pato flips STRIPE_MODE and STRIPE_ALLOW_LIVE.
//
// MESITA-6462's subscription start is gone (MESITA-7311, schema MESITA-7317):
// this door sells only the one-time year.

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

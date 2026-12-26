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
// Body: { place_id: uuid, tier: 1, return_url: string, partner_code?: string }
// Response: { ok: true, url: string, notice?: string }
//         | { ok: false, code: "not_found" | "archived" | "unlisted" | "paid_higher"
//                              | "cap_reached", error }  (HTTP 200)
//         | 400 { ok: false, code: "place_invalid" | "tier_invalid" | "tier_retired"
//                                  | "return_url_invalid", error }
//         | 503 { ok: false, code: "stripe_unavailable", error }
// tier 2 (Max) is retired (MESITA-6696): 400 tier_retired; any other tier
// but 1 is 400 tier_invalid (parseRefillStart, SOLD_TIERS).
// `notice`: the place already runs at or above the tier ("This place
// already has Mesita Max; your Upgrade keeps Mesita Max until Dec 3").
//
// With genesis_premier_plans on (MESITA-5703) the server names the purchase
// from the place's days; the body stays { place_id, tier, return_url }, never
// a price or a kind. new: no days of the plan, full price. renew: the same
// plan runs, full price, the year queued behind it. upgrade (NOT reachable
// from this door while Max is not sold: tier 2 is refused tier_retired
// before any check): Pro days left and tier 2, premier_upgrade_quote's
// amount for the difference, the end date unchanged (notice: "Mesita Pro
// becomes Mesita Max until Dec 3; you pay only the difference"); a quote that
// cannot be made (the Pro days ended) answers code "no_pro". Pro while Max
// runs: code "downgrade". One open
// purchase per place and tier: the same guest's open Checkout is answered
// again ({ ok: true, url, resumed: true }); another's is
// 409 { ok: false, code: "in_progress", error }.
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
// MESITA-6462's subscription start is gone (MESITA-7311, schema MESITA-7317):
// this door sells only the one-time year.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { parseRefillStart } from "../_shared/premier/premier-purchase.ts";
import { startRefill } from "../_shared/premier/refill-checkout.ts";

serveJson("consumer-premier-refill-start", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  // MESITA-7700: off, this door refuses before anything is read or charged.
  const off = await capabilityRefusal(ctx.admin, "premier");
  if (off) return off;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const parsed = parseRefillStart(bodyRes.body);
  if (!parsed.ok) return json({ ok: false, code: parsed.code, error: parsed.error }, 400);
  return await startRefill(ctx, parsed.start);
});

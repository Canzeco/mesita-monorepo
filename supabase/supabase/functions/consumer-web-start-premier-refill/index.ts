// Supabase Edge Function — consumer-web-start-premier-refill
//
// MESITA-3168: a signed-in guest buys an Upgrade pack for a place (one year
// of Mesita Pro for 99 USD or of Mesita Max for 999 USD, MESITA-3919; no owner check). The checks run
// first (premier_refill_check, the same refusals premier_add_days would
// answer); then a purchase row and a Stripe Checkout `payment`, card only.
// Nothing is granted here: the days land when consumer-web-get-premier-refill
// (Checkout's return) or supabase-cron-sync-premier sees the Checkout paid.
//
// Body: { place_id: uuid, tier: 1 | 2, return_url: string }
// Response: { ok: true, url: string, notice?: string }
//         | { ok: false, code: "not_found" | "archived" | "unlisted" | "paid_higher"
//                              | "cap_reached", error }  (HTTP 200)
//         | 503 { ok: false, code: "stripe_unavailable", error }
// `notice`: the place already runs at or above the tier ("This place is
// already has Mesita Max; your Upgrade keeps Mesita Max until Dec 3").
//
// Stripe stays in test mode until Pato flips STRIPE_MODE and STRIPE_ALLOW_LIVE.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { parseRefillStart } from "../_shared/premier/premier-purchase.ts";
import { startRefill } from "../_shared/premier/refill-checkout.ts";

serveJson("consumer-web-start-premier-refill", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const parsed = parseRefillStart(bodyRes.body);
  if (!parsed.ok) return json({ ok: false, code: parsed.code, error: parsed.error }, 400);
  return await startRefill(ctx, parsed.start);
});

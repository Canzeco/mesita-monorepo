// Supabase Edge Function — business-premier-start
//
// MESITA-7478 (Pato, 2026-12-19): Premier bought in Mesita Business is a
// yearly Stripe subscription on Mesita's own account; bought in the guest app
// it stays a one-time year (consumer-premier-refill-start). Behind
// genesis_premier_plans. Google sign-in only (the Business door).
//
// The owner presses Subscribe on the place's Premier page: the server reads
// the yearly price (Admin › Pricing), refuses what the place cannot take, and
// opens one Stripe Checkout in mode `subscription`
// (_shared/premier/premier-subscription.ts, startOwnerSubscription). A place
// with paid days left starts with a trial to the day they end, so the card is
// first charged then. Nothing is granted here: each paid invoice adds a year
// when business-premier-get, Stripe's webhook or cron-premier-sync reads it.
//
// Body: { place_id: uuid, tier: 1, return_url: string }
//   return_url is the place's Premier page: https://<host>.mesita.ai/places/<place_id>/premier
// Response: { ok: true, url: string, mode: "subscription", first_charge_at?: string, notice?: string }
//         | { ok: true, url: string, resumed: true }          (the owner's own open Checkout)
//         | { ok: false, code: "subscribed" | "not_found" | "archived" | "unlisted" | "downgrade", error }  (HTTP 200)
//         | 400 { ok: false, code: "place_invalid" | "tier_invalid" | "tier_retired" | "return_url_invalid", error }
//         | 403 { ok: false, code: "owner_only", error }   (anyone but the place's owner seat)
//         | 404 { ok: false, code: "not_available", error } (genesis_premier_plans off)
//         | 409 { ok: false, code: "in_progress", error }
//         | 503 { ok: false, code: "stripe_unavailable" | "prices_unavailable", error }
//
// No referral code: a code is the one-time year's.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { startOwnerSubscription } from "../_shared/premier/premier-subscription.ts";

serveJson("business-premier-start", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await startOwnerSubscription(ctx, bodyRes.body);
});

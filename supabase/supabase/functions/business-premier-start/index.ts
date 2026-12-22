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
// code takes 20% off the amount the server named, rounded half up, checked
// again here (the place's own owner's code is own_code). Refused:
// { ok: false, code: "not_found" | "expired" | "own_code", error, message: { en, es } },
// no purchase, no Checkout. Applied: the answer adds partner_code, list_cents,
// discount_cents. Flag off: a sent code is refused with partner_codes_off.
// A discounted amount under Stripe's minimum: { ok: false, code: "below_minimum" }.
//
// MESITA-6462's subscription start is gone (MESITA-7311, schema MESITA-7317):
// this door sells only the one-time year.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { startOwnerRefill } from "../_shared/premier/refill-checkout.ts";

serveJson("business-premier-start", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  // MESITA-7700: off, this door refuses before anything is read or charged.
  const off = await capabilityRefusal(ctx.admin, "premier");
  if (off) return off;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await startOwnerRefill(ctx, bodyRes.body);
});

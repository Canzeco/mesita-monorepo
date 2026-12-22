// Supabase Edge Function — consumer-premier-anonymous-start
//
// MESITA-6904 (Pato 2026-12-14: Premier must be buyable on mesita.ai, from a
// place's own page, with no sign-in): the guest web's Upgrade page buys a year
// of Premier for any place, claimed or not (MESITA-6931: anyone may upgrade a
// place they do not own). The same start as
// consumer-premier-refill-start (_shared/premier/refill-checkout.ts
// startAnonymousRefill → startRefill), at the same price from Admin › Pricing,
// on the same Stripe Checkout `payment`, with no payer: the
// premier_refill_purchases row has consumer_id null and Checkout names no
// Customer. Nothing is granted here: the days land when
// consumer-premier-anonymous-get (Checkout's return), cron-premier-sync or
// webhook-stripe-platform-event sees the Checkout paid.
//
// Any caller: the publishable key, no session read (a session is ignored, so
// the purchase is anonymous whoever sends it). A place with Premier running
// gets a renewal: a year queued after the running one. One open purchase per
// place: a second press gets the open anonymous Checkout back
// (`resumed: true`), with another code it replaces it; a signed-in guest's
// open Checkout answers 409 in_progress. Abuse limits: the caller's address
// must be known (else 400 address_unknown) and every start takes one of
// Creation's starts per address per hour (429 slow_down).
//
// Body: { place_id: uuid, return_url: string, partner_code?: string }
//   Never a tier, a price or a kind: the tier is Premier, the server prices.
//   return_url: the place's Upgrade page, https://mesita.ai/place/<slug>/upgrade.
//   partner_code: 20% off a place's first Premier purchase, checked here again.
// Response: { ok: true, url, notice?, resumed?, partner_code?, list_cents?, discount_cents? }
//   HTTP 200 { ok: false, code, error }: not_found · archived · unlisted ·
//     cap_reached · downgrade · code_not_found · expired · code_first_only ·
//     partner_codes_off · below_minimum
//   400 place_invalid · return_url_invalid · address_unknown
//   409 in_progress   429 slow_down
//   503 stripe_unavailable · partner_code_unavailable · prices_unavailable
//
// verify_jwt = true (the publishable key's JWT), like the guest web's reads.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { openRequest } from "../_shared/core/request.ts";
import { startAnonymousRefill } from "../_shared/premier/refill-checkout.ts";

serveJson("consumer-premier-anonymous-start", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  // MESITA-7700: off, this door refuses before anything is read or charged.
  const off = await capabilityRefusal(ctx.admin, "premier");
  if (off) return off;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await startAnonymousRefill({ ...ctx, req }, bodyRes.body);
});

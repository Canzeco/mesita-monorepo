// Supabase Edge Function — consumer-place-create-anonymous-start
//
// MESITA-6612 (Pato 2026-12-10: "No ocupas reclamar el negocio para
// agregarlo. Primero agregas el negocio y luego lo reclamas"): the guest
// web's Add a place (apps/web-landing), with NO sign-in. The same paid start
// as consumer-place-create-start, at the same price and on the same Stripe
// Checkout, with no payer: the place_creation_payments row has consumer_id
// null and sells the place, or the place + Premier (MESITA-6756), with a
// referral code on either (MESITA-6759), Checkout names no
// Customer, and no add flow is written. Nothing is created here: once Stripe
// says paid, consumer-place-create-anonymous-get (Checkout's return),
// webhook-stripe-platform-event or cron-place-creates-sync creates the place
// with no owner; it is claimed later like any other place.
// (_shared/places/place-create-checkout.ts startAnonymousPlaceCreateCheckout,
// _shared/places/place-create-payment.ts owns every move.)
//
// Any caller: the publishable key, no session read (a session is ignored, so
// the row is anonymous whoever sends it). Abuse limits: the caller's address
// must be known (else 400 address_unknown); a place Mesita holds opens free
// with no Google read and no row; the one paid Google read takes a slot of
// google_suggests_per_caller_hour by a keyed hash of the address (429
// slow_down with retry_at); every fresh Checkout takes one of Creation's
// starts per address per hour (slow_down).
//
// Body: { google_place_id: string, name?: string, return_url: string,
//         plan?: 0, partner_code?: string }  The place alone, priced by the
//   server as on the signed door (Premier is sold on its own, MESITA-7219).
//   language? ("en" | "es", MESITA-7534): the words and language of Stripe's
//   page; anything else is the browser's, never a refusal.
//   partner_code (MESITA-6759): 20% off the
//   whole payment, checked here again after the address slot is spent.
// Response (HTTP 200 unless noted):
//   { ok: true, exists: true, place: { id, slug } }
//   { ok: true, url, row_id, amount_cents, currency: "usd" }
//   { ok: false, code: "free_mode" | "create_off" | "slow_down"
//                    | "place_not_listed" | <the verdict's refusal>, error }
//   { ok: false, code: "not_found" | "expired" | "partner_codes_off", error, message: { en, es } }
//   400 invalid · address_unknown   429 slow_down
//   503 stripe_unavailable · not_configured · prices_unavailable
//
// verify_jwt = true (the publishable key's JWT), like the guest web's reads.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { isAllowedReturnUrl } from "../_shared/integrations/stripe/stripe.ts";
import { startAnonymousPlaceCreateCheckout } from "../_shared/places/place-create-checkout.ts";
import { parsePlan } from "../_shared/places/place-create-row.ts";
import { parseGooglePlaceId } from "../_shared/places/place-id.ts";

serveJson("consumer-place-create-anonymous-start", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const googlePlaceId = parseGooglePlaceId(body.google_place_id);
  const returnUrl = typeof body.return_url === "string" ? body.return_url : "";
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 300) : null;
  if (!googlePlaceId) {
    return json({ ok: false, code: "invalid", error: "google_place_id is required" }, 400);
  }
  if (!isAllowedReturnUrl(returnUrl)) {
    return json({ ok: false, code: "invalid", error: "return_url is not a Mesita address" }, 400);
  }
  const plan = parsePlan(body.plan);
  if (plan === null) return json({ ok: false, code: "invalid", error: "plan must be 0" }, 400);

  const language = body.language === "es" || body.language === "en" ? body.language : null;

  return await startAnonymousPlaceCreateCheckout({ ...ctx, req }, { googlePlaceId, name, returnUrl, plan, partnerCode: body.partner_code, language });
});

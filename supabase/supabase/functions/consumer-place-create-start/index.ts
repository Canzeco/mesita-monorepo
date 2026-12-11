// Supabase Edge Function — consumer-place-create-start
//
// MESITA-5180: a signed-in guest pays to add a NEW place to Mesita (US$10 by
// default, Configurations › Creation). Checks in order: signed in (no
// anonymous guest), the input, "guests may add places" (create_on_open), a
// place Mesita already holds (opens it free, no row), charging on (else
// `free_mode`: the free create still serves), ten starts per hour per address
// across accounts, then the ledger row (≤ 3 open per guest, one per place)
// and a Stripe Checkout `payment` on Mesita's own account, card only. Nothing
// is created here: consumer-place-create-get (Checkout's return) or
// cron-place-creates-sync creates once Stripe says paid
// (_shared/places/place-create-payment.ts owns every move).
//
// Body: { google_place_id: string, name?: string, return_url: string,
//         plan?: 0 | 1 | 2 }  plan: the place only (0, the default), + a year
//         of Premier Pro (1) or Max (2), one payment (MESITA-5712); the
//         server prices both parts, the client never sends a price. A plan
//         while genesis_premier_plans is off answers `plans_off`.
//         MESITA-6466: with premier_subscriptions on, plan 1 or 2 is ONE
//         Checkout in mode `subscription` (the one-time Standard line + the
//         yearly Pro or Max line, both charged now, no trial; renews yearly
//         until renewal is turned off), plans are on sale whatever
//         genesis_premier_plans says, and a partner_code takes its 20% off
//         the first invoice only (MESITA-6577: a duration-once coupon; the
//         yearly price renews in full). The answer
//         adds mode: "subscription" and renews_on. The place is still made
//         only from the paid row; its premier_subscriptions row is written
//         once the place exists. Off: exactly as before.
//       partner_code?: string  (MESITA-5752, behind genesis_partners) a
//         partner's code: 20% off the whole payment, rounded half up, checked
//         again here. Refused: not_found · expired · own_code, no Checkout.
//         Flag off: a sent code is refused with partner_codes_off, nothing opens.
//       flow_id?: string  (MESITA-6390) the add flow the pricing read minted;
//         an opened Checkout writes checkout_started on it, or on a fresh
//         flow when it is absent or another user's, and the payment row
//         keeps that flow (add_paid · place_added · add_abandoned follow).
// Response (HTTP 200 unless noted; 401 sign_in, 400 invalid, as consumer-place-create):
//   { ok: true, exists: true, place: { id, slug } }
//   { ok: true, url, row_id, amount_cents, currency: "usd" }
//     (+ plan, place_cents, plan_cents when a plan was bought; amount_cents
//      and the parts are what Stripe charges)
//     (+ partner_code, list_cents, discount_cents when a code applied)
//   { ok: false, code: "not_found" | "expired" | "own_code", error, message: { en, es } }
//   { ok: false, code: "below_minimum", error }
//   { ok: false, code: "free_mode" | "sign_in" | "create_off" | "too_many_open"
//                    | "slow_down" | "invalid" | "plans_off", error }
//   429 { ok: false, code: "create_quota_exceeded", error }  the preview meter
//     (Google look-ups per day), never a count of adds: a paid add takes no
//     daily slot, so a guest may pay to add any number a day (MESITA-6299)
//   503 { ok: false, code: "stripe_unavailable" | "partner_code_unavailable", error }
//   503 { ok: false, code: "not_configured", env_var, error }
//     (MESITA-6460) no Stripe key in STRIPE_MODE's universe: nothing opens.
//     The place line charges the Stripe Price Admin › Pricing's save stored
//     (platform_stripe_prices), "Mesita Standard". No stored Price for the
//     saved amount still opens the Checkout at that amount (price_data on
//     the stored Product, or an inline one) and logs catalog_price_missing.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isAllowedReturnUrl } from "../_shared/integrations/stripe/stripe.ts";
import { startPlaceCreateCheckout } from "../_shared/places/place-create-checkout.ts";
import { parseGooglePlaceId } from "../_shared/places/place-id.ts";
import { parsePlan } from "../_shared/places/place-create-payment.ts";

serveJson("consumer-place-create-start", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { user } = ctx;
  if (user.raw?.is_anonymous === true) {
    return json({ ok: false, code: "sign_in", error: "Sign in to add places to Mesita." }, 401);
  }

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
  if (plan === null) return json({ ok: false, code: "invalid", error: "plan must be 0, 1 or 2" }, 400);

  return await startPlaceCreateCheckout({ ...ctx, headers: req.headers }, {
    googlePlaceId,
    name,
    returnUrl,
    plan,
    partnerCode: body.partner_code,
    flowId: body.flow_id,
  });
});

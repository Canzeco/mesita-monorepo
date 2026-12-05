// Supabase Edge Function — consumer-place-create-start
//
// MESITA-5180: a signed-in guest pays to add a NEW place to Mesita (US$1 by
// default, Configurations › Creation). Checks in order: signed in (no
// anonymous guest), the input, "guests may add places" (create_on_open), a
// place Mesita already holds (opens it free, no row), charging on (else
// `free_mode`: the free create still serves), ten starts per hour per address
// across accounts, then the ledger row (≤ 3 open per guest, one per place),
// the account's daily add limit (places_added_per_account_day, one count with
// the free and Business adds; a fresh row only, before Stripe is asked) and a
// Stripe Checkout `payment` on Mesita's own account, card only. Nothing
// is created here: consumer-place-create-get (Checkout's return) or
// cron-place-creates-sync creates once Stripe says paid
// (_shared/places/place-create-payment.ts owns every move).
//
// Body: { google_place_id: string, name?: string, return_url: string }
// Response (HTTP 200 unless noted):
//   { ok: true, exists: true, place: { id, slug } }
//   { ok: true, url, row_id, amount_cents, currency: "usd" }
//   { ok: false, code: "free_mode" | "sign_in" | "create_off" | "too_many_open"
//                    | "slow_down" | "invalid", error }
//   { ok: false, code: "create_quota_exceeded", error, retry_at }
//   503 { ok: false, code: "stripe_unavailable" | "limit_unavailable", error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isAllowedReturnUrl } from "../_shared/integrations/stripe/stripe.ts";
import { startPlaceCreateCheckout } from "../_shared/places/place-create-checkout.ts";

serveJson("consumer-place-create-start", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { user } = ctx;
  if (user.raw?.is_anonymous === true) {
    return json({ ok: false, code: "sign_in", error: "Sign in to add places to Mesita." });
  }

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const googlePlaceId = typeof body.google_place_id === "string" ? body.google_place_id.trim() : "";
  const returnUrl = typeof body.return_url === "string" ? body.return_url : "";
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 300) : null;
  if (!googlePlaceId || googlePlaceId.length > 512) {
    return json({ ok: false, code: "invalid", error: "google_place_id is required" });
  }
  if (!isAllowedReturnUrl(returnUrl)) {
    return json({ ok: false, code: "invalid", error: "return_url is not a Mesita address" });
  }

  return await startPlaceCreateCheckout({ ...ctx, headers: req.headers }, { googlePlaceId, name, returnUrl });
});

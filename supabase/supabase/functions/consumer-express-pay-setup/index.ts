// Supabase Edge Function — consumer-express-pay-setup
//
// MESITA-4384: what the Apple Pay / Google Pay button needs before it draws
// on the Offers sheet (Stripe's Express Checkout Element in deferred mode;
// "express" never means a Connect Express account). Runs the place and
// voucher gates the buy runs, the kill switch, and the payment method
// domain check; writes NO purchase rows (only the account's domain stamps).
// The buy itself is consumer-voucher-buy with `express: true`.
//
// Body: { place_id: uuid, voucher | items: [{ voucher, qty }], native?: true }
//   Example: { "place_id": "…", "items": [{ "voucher": "voucher_1000", "qty": 1 }] }
//   `native: true` (the phone app, MESITA-5929): the wallet sheet is the
//   phone's own, so the payment method domain check is skipped and
//   domains_inactive is never the answer.
// Response 200:
//   { ok: true, available: true, wallets: ["apple_pay", "google_pay"],
//     publishable_key, stripe_account, amount_cents (Stripe's units, the
//     PaymentIntent's own toStripeAmount), currency, country, label }
//   { ok: true, available: false, code } — a business refusal; the sheet
//     shows no express slot and the card path stays as today. Codes: the
//     buy's (no_account, currency_mismatch, paused, not_available, not_yet,
//     needs_card_payments, needs_instagram,
//     below_minimum, voucher_retired) plus disabled (the kill switch
//     app_config.money_config.express_wallets is []) and domains_inactive
//     (mesita.ai is not an active wallet domain on the place's account, or
//     the 1.5 s check timed out; web callers only).
// Misuse: 400 bad_body (+field) · 401 sign_in · 404 place · 503 payments not
//   configured.
//
// MESITA-7718: a Special voucher (special_small, special_big) runs the buy's
// own Special gates here too, so `code` may also be special_off (the flag
// special_vouchers or money_config.collect_special_share is off),
// special_sold_out or special_unavailable. A Special voucher with another
// line or qty above 1 is the buy's 400 bad_body (field items).
//   Example request:  { "place_id": "5b0b7d0e-7a52-4a55-9a53-0c1f6d1c2a11", "items": [{ "voucher": "special_small", "qty": 1 }], "native": true }
//   Example response: { "ok": true, "available": false, "code": "special_off" }
//
// MESITA-4708: vouchers only. The bill mode (MESITA-4386, `bill`) is gone
// with the card part of a bill: `bill` answers { ok: true, available: false,
// code: "cards_off" }.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { parseBasket } from "../_shared/wallet/voucher-basket.ts";
import { expressPaySetup } from "../_shared/wallet/express-setup.ts";

serveJson("consumer-express-pay-setup", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_body", field: "place_id", error: "place_id must be a Mesita place id" }, 400);
  if (bodyRes.body.bill !== undefined) return json({ ok: true, available: false, code: "cards_off" });
  const basket = parseBasket(bodyRes.body);
  if (!basket.ok) {
    if (basket.code === "voucher_retired") return json({ ok: true, available: false, code: basket.code });
    return json({ ok: false, code: "bad_body", field: "items", error: basket.error }, 400);
  }

  return await expressPaySetup(admin, user, { placeId, items: basket.items, native: bodyRes.body.native === true });
});

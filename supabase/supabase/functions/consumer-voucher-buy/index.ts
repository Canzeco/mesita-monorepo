// Supabase Edge Function — consumer-voucher-buy
//
// MESITA-3303: a signed-in guest buys vouchers at a place, with a saved card
// (`card_pm_id`) or express pay (`express`). ONE PaymentIntent on the place's
// own connected account (a direct charge); it carries Mesita's application
// fee only when the switch for that voucher kind is on
// (_shared/wallet/fee.ts collectSwitchFor). The rows open as `opening` in
// wallet_purchases, the lead under the guest's request_id, and read `open`
// once they name the PaymentIntent. The credit lands when Stripe says paid:
// in this call when the PaymentIntent it reads has succeeded (the first tap
// or a replay), else on the Connect receiver, the cron or the next Wallet
// read (_shared/wallet/purchase-pi.ts).
//
// MESITA-3552: with `card_pm_id` (a card saved on the guest's own platform
// customer, payments mode) there is no Checkout: the card is copied to the
// place's account and charged there with a PaymentIntent, in one tap
// (_shared/wallet/voucher-card.ts). Every gate below runs the same either way.
//
// MESITA-3841: a BASKET. `items: [{ voucher, qty }]` buys several vouchers
// with ONE charge, all or nothing (the old `voucher` field is a basket of
// one). Small, Medium and Big take qty 1..5 (MESITA-7238). Every gate
// runs per voucher; the place cap counts the whole basket. One row per unit:
// the lead under request_id, the others pointing to it (basket_lead_id).
//
// MESITA-4065: a SAVED CARD IS REQUIRED. The Stripe Checkout branch is gone:
// the Offers page is the checkout (pick vouchers, pick a card, Pay) and a
// guest with no card adds one in the app first. Without `card_pm_id` the
// answer is 409 card_required; an old bundle's `return_url` is ignored.
// Validation order: body shape (400 bad_body + field), then the card gate
// (voucherBuyGate), then the place and voucher gates. A replay of the same
// request_id never opens a second PaymentIntent.
//
// MESITA-5134, ONE PACKAGE: every line carries `expected_cents`, the one
// unit's { price_cents, credit_cents } the guest was shown; a line that
// differs from today's (or has none) answers 409 price_changed with the
// current `lines`, before any row or charge.
// A basket with a Big (voucher_5000) asks the bank for 3-D Secure.
//
// A basket naming a deleted voucher (voucher-basket.ts RETIRED_VOUCHERS)
// answers 409 voucher_retired, before any row or charge.
//
// Body: { place_id: uuid, voucher: voucher_200|voucher_1000|voucher_5000,
//         expected_cents: { price_cents, credit_cents } (with voucher),
//         items?: [{ voucher, qty, expected_cents: { price_cents, credit_cents } }] (in place of voucher),
//         request_id: uuid (one per basket and card; every retry after an
//           unknown outcome carries the same),
//         card_pm_id: pm_… (a card saved on the guest's own customer),
//         origin?: "pay_bill" (MESITA-5145: bought from the Pay Bill offer;
//           stored on wallet_purchases.origin; other values 400 bad_body
//           field=origin. parseBasket reads only items / voucher /
//           expected_cents, so an old door ignores the field) }
// Response: { ok: true, purchase_id, card: { status: succeeded | processing |
//   requires_action, payment_intent_id, client_secret?, stripe_account?,
//   publishable_key? }, earlier?: true, resumed?: true,
//   charged_card?: { brand, last4 } }
// `resumed` (MESITA-7791): the purchase answered is a twin's, kept under
// another request_id, whether or not it had its PaymentIntent (`earlier` only
// when it had): this request_id has no row and can never finish it.
// MESITA-5848, ONE OPEN PURCHASE PER GUEST, PLACE AND VOUCHER: a new
// request_id while the guest's purchase of the same vouchers at the place is
// still being paid or under review (never paid) opens nothing: the answer is
// that purchase's (`purchase_id` is its id, `earlier: true`), resumed as a
// replay would, with `charged_card` (MESITA-5906): the card that purchase
// charges, which may not be this tap's card_pm_id. One paid another way (express vs card) answers 409
// in_progress. A closed purchase never counts: the same voucher can be
// bought again on purpose.
// Refusals (stable `code`):
//   400 bad_body (+field) · 401 sign_in · 409 card_required (add a card in the app)
//   404 card_not_found (not the guest's saved card: list the cards again)
//   409 card_declined (+decline_code) | card_needs_auth | closed | in_progress
//   404 place · 409 no_account | currency_mismatch | paused | not_available |
//   not_yet | needs_card_payments | needs_instagram | voucher_retired |
//   price_changed (+lines) |
//   below_minimum | place_cap (MESITA-3947) | guest_cap (MESITA-7247: more
//   than one guest may hold here; +held_cents, limit_cents, currency)
//   429 daily_limit (+retry_at; MESITA-5760)
//   502 card_failed | stripe_unreachable · 503 payments not configured
//
// MESITA-7728, PAYMENTS OFF (Admin › Capabilities): a request_id whose
// purchase of this guest already has its PaymentIntent is still answered from
// that purchase (the replay below: the bank's check finished, a lost answer
// asked again); it opens nothing. Any other tap is 404 not_available
// (+capability: "payments") before the body is judged, a row, a limit slot or
// a Stripe call: also a request_id whose purchase is still `opening` with no
// PaymentIntent, since answering it would create and confirm one.
//
// THE GATES, IN ORDER (MESITA-5760 lists them all): body shape → the card or
// express choice → the place is active → the replay (the same request_id:
// reads its PaymentIntent and runs no other gate, takes no limit slot) →
// express kill switch → each voucher's offer gates (buyRefusal) → prices as
// shown (price_changed) → the place's payments account → Stripe configured →
// THE DAILY LIMIT (limit_take voucher_buys_per_guest_day for the guest: past
// Pato's number, 429 daily_limit, logged in app_limit_hits, and nothing is
// written and Stripe is never asked) → the saved card is the guest's own
// (Stripe) → the rows open under the place's credit room (place_cap) and the
// one-open-purchase rule (MESITA-5848) → the PaymentIntent.
// The client secret of a bank check is returned, never logged.
//
// MESITA-4384: EXPRESS PAY (Apple Pay / Google Pay through Stripe's Express
// Checkout Element; "express" never means a Connect Express account). The
// body carries `express: true` INSTEAD of `card_pm_id` (both, or a non-bool
// express → 400 bad_body field=express). The same gates run; then the rows
// open with pay_source 'express' and ONE PaymentIntent on the place's
// account for the server's own amount, card only, with NO payment method and
// NO confirm. The browser confirms it with the client secret, then sends the
// SAME body (same request_id) again to settle; the replay branches on the
// lead row's pay_source (an express replay needs no card) and never cancels
// a PaymentIntent still waiting for the wallet (expressStepOf).
//   Example (open, and the settle re-call):
//     { "place_id": "…", "items": [{ "voucher": "voucher_1000", "qty": 1 }],
//       "request_id": "…", "express": true }
//   Response: { ok: true, purchase_id, express: { status:
//     requires_payment_method | requires_action, payment_intent_id,
//     client_secret, stripe_account, publishable_key, amount_cents (Stripe's
//     units), decline_code?, error? } }, or once paid { status: succeeded,
//     payment_intent_id, pay_with: apple_pay | google_pay | express } or
//     { status: processing, payment_intent_id }.
//   Refusals beyond the card path's: 409 disabled (the kill switch
//   app_config.money_config.express_wallets is []), 409 closed (cancelled or
//   timed out: start over), 503 payments_unavailable.
//
// MESITA-8078: A WEB PURCHASE (`channel: "web"`, the one-place web app at
// rewards.mesita.ai; docs/vouchers/buy-on-the-web.md). The guest types a card
// into Stripe's own form in the browser, so the body carries NO `card_pm_id`
// and NO `express`; no card is saved. It runs express pay's two steps: the
// rows open with pay_source 'express', pay_with null and channel 'web', and
// ONE PaymentIntent on the place's account, card only, no payment method, no
// confirm, ALWAYS asking the bank for 3-D Secure; the browser confirms it,
// then sends the SAME body again to settle. It never reads
// money_config.express_wallets (that switch is the wallets'). It sells Small
// alone, and only where the web is switched on: the flag `place_web_buy` AND
// the place in app_config.web_places (_shared/core/web-places.ts), checked
// AFTER the replay, so a purchase already open is answered to its end. A
// card declined three times on one purchase cancels it at the next read.
//   Example: { "place_id": "…", "items": [{ "voucher": "voucher_200", "qty": 1,
//     "expected_cents": { "price_cents": 20000, "credit_cents": 21000 } }],
//     "request_id": "…", "channel": "web" }
//   Response: { ok: true, purchase_id, channel: "web", express: { … as express
//     pay's; once paid { status: succeeded, payment_intent_id, pay_with: card } } }
//   Refusals beyond the ones above: 400 bad_body field=channel (not "web"),
//   field=express | card_pm_id | origin (sent with channel web), field=items
//   (anything but Small) · 404 not_available (the web is not switched on at
//   this place) · 409 in_progress (the request id is a phone purchase's, or a
//   phone tap names a web purchase's) · 409 closed (also: too many declines).
//
// MESITA-8140: THE APP IN A BROWSER (app.mesita.ai) buys exactly as the phone
// does, with `card_pm_id`, and adds `browser: true`: the PaymentIntent then
// ALWAYS asks the bank for 3-D Secure, whatever the basket. Nothing is stored.
// 400 bad_body field=browser: any value but true, or sent with channel/express.
//
// MESITA-7718: SPECIAL VOUCHERS (`special_small` at Small's price,
// `special_big` at Big's; docs/vouchers/special.md). Credit a place sells out
// of a Mesita Capital purchase; the bonus is app_config.special_config's. Sold only
// while the flag `special_vouchers` AND money_config.collect_special_share
// are on; both are off. One Special voucher per purchase, qty 1, nothing
// else in the basket. Its room is the advance's, never the place's balance
// limit; place_cap answers only when everything the place owes would pass
// the balance limit and Mesita Capital together. The guest's own limit
// (guest_cap) applies unchanged. The charge carries Mesita's share as Stripe's
// application fee under collect_special_share alone; every other voucher's
// charge follows collect_fee alone (fee.ts collectSwitchFor). A charge Stripe
// refuses is the existing 502 card_failed, with Stripe's code in the log.
//   Refusals beyond the ones above:
//   400 special_alone (field=items: a Special voucher with another line, or
//     qty above 1) · 409 special_off (the flag or the switch is off; answered
//     before any row opens) · 409 special_sold_out (+voucher, left_count: no
//     advance has room for the whole voucher; nothing written) ·
//     409 special_unavailable (the place has no Mesita Capital, a signature
//     is missing or its account is closing) · 409 price_changed (+lines: also
//     when special_config moved between the read and the row)
//   Gate order for a Special voucher: body shape (special_alone) → the card
//   or express choice → the place is active → the replay → express kill
//   switch → special_off → the offer's gates (paused, not_available,
//   no_account, currency_mismatch, special_sold_out, below_minimum) →
//   price_changed → the daily limit → the card → the row under the place's
//   lock (special_unavailable, special_sold_out, place_cap, guest_cap) → the
//   PaymentIntent.
//
// Example request (a Special voucher on a saved card):
//   { "place_id": "5b0b7d0e-7a52-4a55-9a53-0c1f6d1c2a11",
//     "items": [{ "voucher": "special_small", "qty": 1,
//                 "expected_cents": { "price_cents": 20000, "credit_cents": 26666 } }],
//     "request_id": "0f2f4f1e-6a0e-4d0b-8c53-2b1d5a7e9c33", "card_pm_id": "pm_1Q…" }
// Example response:
//   { "ok": true, "purchase_id": "0f2f4f1e-6a0e-4d0b-8c53-2b1d5a7e9c33",
//     "card": { "status": "succeeded", "payment_intent_id": "pi_3Q…" } }
// Example refusal (409):
//   { "ok": false, "code": "special_sold_out", "error": "That one just sold out here.",
//     "voucher": "special_small", "left_count": 0 }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { browserGate, channelGate, expressBodyGate, voucherBuyGate } from "../_shared/wallet/voucher-card-gates.ts";
import { parseBasket, parseOrigin } from "../_shared/wallet/voucher-basket.ts";
import { buyVoucher, heldPurchaseDoor } from "../_shared/wallet/voucher-buy.ts";

serveJson("consumer-voucher-buy", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const userId = user.id;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  // MESITA-7700: off, this door refuses before anything is charged.
  // MESITA-7728: except a request id whose purchase of this guest already has
  // its PaymentIntent, which is answered from that purchase and opens nothing.
  const door = await heldPurchaseDoor(admin, userId, bodyRes.ok ? bodyRes.body.request_id : null);
  if ("refuse" in door) return door.refuse;
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, request_id: requestId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_body", field: "place_id", error: "place_id must be a Mesita place id" }, 400);
  const basket = parseBasket(bodyRes.body);
  if (!basket.ok) {
    if (basket.code === "voucher_retired") return json({ ok: false, code: basket.code, error: basket.error }, 409);
    // MESITA-7718: a Special voucher is bought alone, one unit.
    if (basket.code === "special_alone") return json({ ok: false, code: basket.code, field: "items", error: basket.error }, 400);
    return json({ ok: false, code: "bad_body", field: "items", error: basket.error }, 400);
  }
  if (!isUuid(requestId)) return json({ ok: false, code: "bad_body", field: "request_id", error: "request_id must be a uuid" }, 400);
  // MESITA-8078: a web purchase (rewards.mesita.ai) says so, and sends no
  // saved card, no express and no origin; the browser confirms its card.
  const chan = channelGate(bodyRes.body, basket.items.map((i) => i.voucher));
  if (!chan.ok) return json({ ok: false, code: chan.code, field: chan.field, error: chan.error }, chan.status);
  const web = chan.channel === "web";
  // MESITA-8140: app.mesita.ai pays with a saved card and always asks the bank.
  const inBrowser = browserGate(bodyRes.body);
  if (!inBrowser.ok) return json({ ok: false, code: "bad_body", field: "browser", error: inBrowser.error }, 400);
  // MESITA-5145: where the buy started, stored on the purchase (Admin's
  // bill-offer counts and the bill's processing lock read it).
  const originRes = parseOrigin(bodyRes.body.origin);
  if (!originRes.ok) return json({ ok: false, code: "bad_body", field: "origin", error: originRes.error }, 400);
  // MESITA-4384: express pay or a saved card, never both.
  const how = web ? { ok: true as const, express: true } : expressBodyGate(bodyRes.body);
  if (!how.ok) return json({ ok: false, code: how.code, field: how.field, error: how.error }, how.status);
  const express = how.express;
  // A saved card is required (MESITA-4065) unless the guest pays express.
  let cardPmId = "";
  if (!express) {
    const gate = voucherBuyGate(bodyRes.body);
    if (!gate.ok) return json({ ok: false, code: gate.code, error: gate.error }, gate.status);
    cardPmId = gate.cardPmId;
  }

  return await buyVoucher(admin, userId, { placeId, requestId, items: basket.items, origin: originRes.origin, express, cardPmId, heldOnly: door.heldOnly, channel: chan.channel, browser: inBrowser.browser });
});

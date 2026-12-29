// Supabase Edge Function — consumer-vouchers-list
//
// MESITA-3303: what one place offers the caller right now: which vouchers
// are for sale (the owner's switch on, the place's Stripe account able to
// charge, sales not paused), why the others are not, the catalog's prices
// and bonuses, and the caller's credit at the place (Available, Pending,
// Held). The place screen's Vouchers tab reads it; a signed-out caller gets
// the offer with no balance.
//
// Body: { place_id: uuid, special?: true }
// Response: { ok: true, money: { test_mode, currency, charges_enabled, vouchers,
//                               sell, unavailable, catalog, balance, paused },
//            in_wallet?: boolean (MESITA-3582, signed in only),
//            quick_checkout: boolean (MESITA-8110: a visitor with no account
//            may buy here; only then does the web show that door),
//            cashback: null | { returning_bps,
//                               line: returning|null } }
//   MESITA-5583 (Genesis B4): money.place_credit = { available_cents,
//   limit_cents }, the credit the place can still issue and its limit, from
//   the same room the buy door counts (readCreditRoom); null when that read
//   failed. money.stock says plenty or sold_out per voucher, never "few".
//   MESITA-5600 (Genesis B6): money.checkout_copy = { no_refund: { en, es },
//   invoice: { en, es } }, the two legal lines Buy Credits and the voucher
//   ticket print, from Admin › Translation; a line never saved reads
//   its default.
//   MESITA-4698: the place's two cashback lines (MESITA-4709), null where Loyalty Cards
//   is Off (no cashback is earned there); `line` is the one this caller's
//   next bill falls in (null when signed out).
//   MESITA-7718: `special: true` in the body asks for the place's Special
//   vouchers. Only then, and only while the flag `special_vouchers` AND
//   money_config.collect_special_share are on, the answer gains
//   money.special = { offers: [{ voucher: special_small | special_big,
//   price_cents, bonus_cents, credit_cents, available_after_sec,
//   bonus_after_sec, left_count (whole vouchers the place can still sell;
//   null when unknown, and null while an open advance was paid to anyone but
//   the place's owner now, MESITA-7793: on_sale, reason and max_qty still
//   answer from the true count), on_sale, reason (null | off | needs_account | paused |
//   sold_out), max_qty (0 or 1) }] }. Without the marker, or with the gate
//   off, there is no `special` key and every other field is what it was
//   before Special existed, byte for byte.
//
// Example request:
//   { "place_id": "5b0b7d0e-7a52-4a55-9a53-0c1f6d1c2a11", "special": true }
// Example response (the gate on; the fields above `special` unchanged):
//   { "ok": true, "money": { "test_mode": true, "currency": "mxn", "sell": ["voucher_200", "voucher_1000", "voucher_5000"],
//       "special": { "offers": [
//         { "voucher": "special_small", "price_cents": 20000, "bonus_cents": 6666, "credit_cents": 26666,
//           "available_after_sec": 0, "bonus_after_sec": 10800, "left_count": 75, "on_sale": true, "reason": null, "max_qty": 1 },
//         { "voucher": "special_big", "price_cents": 200000, "bonus_cents": 66660, "credit_cents": 266660,
//           "available_after_sec": 0, "bonus_after_sec": 10800, "left_count": 7, "on_sale": true, "reason": null, "max_qty": 1 }] },
//       "cashback": null } }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";
import { voucherOffer } from "../_shared/wallet/vouchers.ts";
import { quickCheckoutOpen } from "../_shared/wallet/quick-start.ts";
import { inWallet } from "../_shared/wallet/loyalty-cards.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { placeCashbackFor } from "../_shared/wallet/cashback.ts";

serveJson("consumer-vouchers-list", async (req) => {
  // A broken session is a 401; only no session reads as signed out (MESITA-6162).
  const ctx = await consumerOrAnonymousRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const placeRes = await readVoucherPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  if (!placeRes.place) return json({ ok: false, error: "Place not found" }, 404);

  const livemode = paymentsLivemode();
  const [money, card, quick] = await Promise.all([
    // MESITA-7718: the marker asks; voucherOffer reads the gate only then.
    voucherOffer(admin, placeRes.place, user?.id ?? null, livemode, bodyRes.body.special === true ? { special: true } : undefined),
    user ? inWallet(admin, user.id, placeId, livemode) : Promise.resolve(null),
    quickCheckoutOpen(admin, placeId),
  ]);
  // in_wallet (MESITA-3582): this place's Loyalty Card is in the caller's
  // Wallet (pinned or holding entries). Absent when signed out; a failed
  // read omits it rather than claim either way.
  if (card && !card.ok) console.error("[consumer-vouchers-list] in_wallet", JSON.stringify({ error: card.error }));
  // MESITA-4698: cashback, where credit can be born (placeCashbackFor).
  const cashback = await placeCashbackFor(admin, {
    placeId,
    consumerId: user?.id ?? null,
    livemode,
    loyaltyCards: (money as { loyalty_cards?: boolean }).loyalty_cards === true,
    who: "consumer-vouchers-list",
  });
  return json({ ok: true, money: { ...money, cashback }, quick_checkout: quick, ...(card && card.ok ? { in_wallet: card.in_wallet } : {}) });
});

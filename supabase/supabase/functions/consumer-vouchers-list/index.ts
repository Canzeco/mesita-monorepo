// Supabase Edge Function — consumer-vouchers-list
//
// MESITA-3303: what one place offers the caller right now: which vouchers
// are for sale (the owner's switch on, the place's Stripe account able to
// charge, sales not paused), why the others are not, the catalog's prices
// and bonuses, and the caller's credit at the place (Available, Pending,
// Held). The place screen's Vouchers tab reads it; a signed-out caller gets
// the offer with no balance.
//
// Body: { place_id: uuid }
// Response: { ok: true, money: { test_mode, currency, charges_enabled, vouchers,
//                               sell, unavailable, catalog, balance, paused },
//            in_wallet?: boolean (MESITA-3582, signed in only),
//            cashback: null | { welcome_bps, returning_bps,
//                               line: welcome|returning|null } }
//   MESITA-5583 (Genesis B4): money.place_credit = { available_cents,
//   limit_cents }, the credit the place can still issue and its limit, from
//   the same room the buy door counts (readCreditRoom); null when that read
//   failed. money.stock says plenty or sold_out per voucher, never "few".
//   MESITA-5600 (Genesis B6): money.checkout_copy = { no_refund: { en, es },
//   invoice: { en, es } }, the two legal lines Buy Credits and the voucher
//   ticket print, from money_config.checkout_copy; a line never saved reads
//   its default.
//   MESITA-4698: the place's two cashback lines (MESITA-4709), null where Loyalty Cards
//   is Off (no cashback is earned there); `line` is the one this caller's
//   next bill falls in (null when signed out).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";
import { voucherOffer } from "../_shared/wallet/vouchers.ts";
import { inWallet } from "../_shared/wallet/loyalty-cards.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { placeCashbackFor } from "../_shared/wallet/cashback.ts";

serveJson("consumer-vouchers-list", async (req) => {
  // A broken session is a 401, a suspended guest is refused; only no session reads as signed out (MESITA-6162).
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
  const [money, card] = await Promise.all([
    voucherOffer(admin, placeRes.place, user?.id ?? null, livemode),
    user ? inWallet(admin, user.id, placeId, livemode) : Promise.resolve(null),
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
  return json({ ok: true, money: { ...money, cashback }, ...(card && card.ok ? { in_wallet: card.in_wallet } : {}) });
});

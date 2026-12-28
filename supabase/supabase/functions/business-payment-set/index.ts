// Supabase Edge Function — business-payment-set
//
// MESITA-3296: Business › Payments, one setting at a time. The owner and
// Mesita staff only: it is the place's money.
//
// MESITA-5134, ONE PACKAGE, A SWITCH PER OFFER (Pato's spec change,
// 2026-11-28: "each offer is its own per-place switch"). The rates are the
// package's, the same at every place; each place switches Cashback
// (`loyalty_cards`) and each voucher (`voucher_200`, `voucher_1000`,
// `voucher_5000`) On or Off by itself. Turning any of them
// On needs the credits agreement signed at the CURRENT terms version
// (needs_contract) and the place's Stripe account charging in the server's
// payments mode (needs_stripe; the SQL guards refuse too, in either mode:
// the door is the stricter one), and sets Accept Stripe Payments on in the
// same update. Off needs nothing. The gate runs only at switch-on: a Stripe
// pause later stops voucher sales and nothing else.
//
// `prepayments` (Mesita Prepayments) is DERIVED: the same update sets it On
// exactly while one of the three vouchers is. Sent as a key of its own it is
// refused (400 unknown_switch, "This page changed"): a stale tab can never
// make it disagree with the vouchers. `voucher_vip` left with VIP
// (MESITA-5455): an unknown key, refused the same way.
//
// The other switches keep their own keys (how a guest pays the bill):
//   - pay_cards is retired (MESITA-8096): 400 unknown_switch. No card pays a bill.
//   - Pay Bill (cash_payments, MESITA-5605: the Visit Checkout switch): On is
//     refused while Mesita holds Pay Bill off there (409 pay_off_by_mesita);
//     Off is refused since MESITA-7557 (409 pay_bill_always_on): guests
//     who hold the place's credit spend it on the bill.
//   - Accept Stripe Payments (stripe_payments) Off is refused while any offer
//     is on (409 offers_on: offers need card payments).
//
// MESITA-5145, PREPAY-ONLY MVP: Cashback is off at every place and
// `loyalty_cards` is refused as a key (400 unknown_switch); the SQL guard
// raises cashback_off: on any attempt to turn it on.
//
// MESITA-8092, THREE VOUCHERS SELL: `voucher_1000` (Medium) is switched On
// and Off like Small and Big, under the same gates. A voucher taken off sale
// (OFF_SALE_VOUCHERS, empty today) could only be turned Off.
//
// MESITA-5727: "Is this your guest?" is asked on every checkout
// (service-bill-get); no place switch decides it.
//
// MESITA-6542: `bids` (Payments › Bids) is a plain switch: whether the place
// takes guest bids, default On, no gate to turn it On.
//
// MESITA-8097: the colour of the place's card is saved here too, on the same
// page and by the same people: { place_id, card_color } with a key of
// CARD_COLORS, alone in its call. Answers { ok: true, card_color }; any other
// value is 400 unknown_color and writes nothing.
//
// Body: { place_id: uuid, key: voucher_200|voucher_1000|voucher_5000|stripe_payments|cash_payments|bids, enabled: boolean }
// Response: { ok: true, settings: { ...every setting } }
//   400 { code: unknown_switch (also the retired pay_cards, loyalty_cards and
//         prepayments) | invalid }
//   403 { code: owner_only } (an editor or viewer) · 404 not_found
//   409 { code: needs_contract | needs_stripe | offers_on | cashback_off | pay_off_by_mesita | pay_bill_always_on }
//   500 { code: internal, request_id } (the real error is logged under the id)
// Every refusal is { ok: false, code, error } with `error` shown as is.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { isPaymentKey } from "../_shared/business/payments-settings.ts";
import { alwaysOnSwitchOff, offSaleSwitchOn, retiredKey } from "../_shared/business/payment-offers.ts";
import { internal, setPaymentSwitch } from "../_shared/business/payment-switch.ts";
import { saveCardColor } from "../_shared/business/card-color.ts";
import { isCardColor } from "../_shared/places/card-colors.ts";

const UNKNOWN_SWITCH = { ok: false, code: "unknown_switch", error: "This page changed. Reload it." };

serveJson("business-payment-set", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, key, enabled } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);
  const color = bodyRes.body.card_color;
  if (color !== undefined) {
    if (!isCardColor(color)) return json({ ok: false, code: "unknown_color", error: "This page changed. Reload it." }, 400);
    const access = await requirePlaceAccess(admin, user, placeId);
    if (access instanceof Response) return access;
    if (!canManage(access.role)) return ownerOnly();
    const { error } = await saveCardColor(admin, { placeId, userId: user.id }, color);
    if (error) return internal("card_color", error.message);
    return json({ ok: true, card_color: color });
  }
  // prepayments is derived from the vouchers and
  // Cashback (loyalty_cards) is off in the MVP (MESITA-5145), so none is a
  // key any more; a setting that left is unknown_switch too.
  if (!isPaymentKey(key) || retiredKey(key)) return json(UNKNOWN_SWITCH, 400);
  if (typeof enabled !== "boolean") {
    return json({ ok: false, code: "invalid", error: "enabled must be true or false" }, 400);
  }
  // A voucher that is off sale only turns Off (none is, MESITA-8092).
  if (offSaleSwitchOn(key, enabled)) return json(UNKNOWN_SWITCH, 400);
  // MESITA-7557: Pay Bill is always on; its switch only turns On.
  if (alwaysOnSwitchOff(key, enabled)) {
    return json({ ok: false, code: "pay_bill_always_on", error: "Pay Bill is always on: guests who hold your credit spend it on the bill." }, 409);
  }

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  return await setPaymentSwitch(admin, { placeId, userId: user.id }, key, enabled);
});

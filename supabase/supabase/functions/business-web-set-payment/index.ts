// Supabase Edge Function — business-web-set-payment
//
// MESITA-3296: Business › Payments, one setting at a time. The owner and
// Mesita staff only: it is the place's money.
//
// MESITA-5134, ONE PACKAGE, A SWITCH PER OFFER (Pato's spec change,
// 2026-11-28: "each offer is its own per-place switch"). The rates are the
// package's, the same at every place; each place switches Cashback
// (`loyalty_cards`) and each voucher (`voucher_welcome`, `voucher_200`,
// `voucher_1000`, `voucher_5000`) On or Off by itself. Turning any of them
// On needs the credits agreement signed at the CURRENT terms version
// (needs_contract) and the place's Stripe account charging in the server's
// payments mode (needs_stripe; the SQL guards refuse too, in either mode:
// the door is the stricter one), and sets Accept Stripe Payments on in the
// same update. Off needs nothing. The gate runs only at switch-on: a Stripe
// pause later stops voucher sales and nothing else.
//
// `prepayments` (Mesita Prepayments) is DERIVED: the same update sets it On
// exactly while one of the four vouchers is. Sent as a key of its own it is
// refused (400 unknown_switch, "This page changed"): a stale tab can never
// make it disagree with the vouchers. `voucher_vip` left with VIP
// (MESITA-5455): an unknown key, refused the same way.
//
// The other switches keep their own keys (how a guest pays the bill):
//   - Mesita Payments (pay_cards) On needs the Stripe account charging.
//   - Accept Stripe Payments (stripe_payments) Off is refused while any offer
//     is on (409 offers_on: offers need card payments).
//
// MESITA-5145, PREPAY-ONLY MVP: Cashback is off at every place and
// `loyalty_cards` is refused as a key (400 unknown_switch); the SQL guard
// raises cashback_off: on any attempt to turn it on.
//
// Body: { place_id: uuid, key: voucher_welcome|voucher_200|voucher_1000|voucher_5000|stripe_payments|cash_payments|pay_cards|guest_check, enabled: boolean }
// Response: { ok: true, settings: { ...every setting } }
//   400 { code: unknown_switch | invalid }
//   409 { code: needs_contract | needs_stripe | offers_on | cashback_off }
//   500 { code: internal, request_id } (the real error is logged under the id)
// Every refusal is { ok: false, code, error } with `error` shown as is.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { isOfferSwitchKey, isPaymentKey, needsStripe, readAccount, readContract, readSettings, stripeStateOf } from "../_shared/business/payments.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { anyOfferOn, guardRefusal, NEEDS_STRIPE, offerGate, offerPatch, retiredKey } from "./offers.ts";

const UNKNOWN_SWITCH = { ok: false, code: "unknown_switch", error: "This page changed. Reload it." };
const OFFERS_ON = { ok: false, code: "offers_on", error: "Turn the offers off first: they need card payments." };

/** 500 with an id the owner can send; the Postgres text stays in the log. */
function internal(where: string, err: unknown): Response {
  const requestId = crypto.randomUUID();
  console.error("[business-web-set-payment] internal", JSON.stringify({ request_id: requestId, where, error: errorMessage(err) }));
  return json({
    ok: false,
    code: "internal",
    request_id: requestId,
    error: `Something went wrong. Try again; if it repeats, send Mesita this code: ${requestId}.`,
  }, 500);
}

serveJson("business-web-set-payment", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, key, enabled } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);
  // prepayments is derived from the vouchers and
  // Cashback (loyalty_cards) is off in the MVP (MESITA-5145), so none is a
  // key any more; a setting that left is unknown_switch too.
  if (!isPaymentKey(key) || retiredKey(key)) return json(UNKNOWN_SWITCH, 400);
  if (typeof enabled !== "boolean") {
    return json({ ok: false, code: "invalid", error: "enabled must be true or false" }, 400);
  }

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();

  let patch: Record<string, unknown>;
  try {
    const current = await readSettings(admin, placeId);
    const on = enabled;
    if (isOfferSwitchKey(key)) {
      if (on) {
        const [contract, account] = await Promise.all([readContract(admin, placeId), readAccount(admin, placeId)]);
        const refused = offerGate(on, () => contract, () => stripeStateOf(account, paymentsLivemode()));
        if (refused) return json(refused, 409);
      }
      patch = offerPatch(current, key, on);
    } else {
      if (key === "stripe_payments" && !on && anyOfferOn(current)) return json(OFFERS_ON, 409);
      if (on && needsStripe(key)) {
        const account = await readAccount(admin, placeId);
        if (stripeStateOf(account, paymentsLivemode()) !== "charging") return json(NEEDS_STRIPE, 409);
      }
      patch = { [key]: on };
    }
  } catch (err) {
    return internal("read", err);
  }

  // Update the row, insert only when there is none (MESITA-3603): an upsert's
  // INSERT half is CHECKed before ON CONFLICT, with the column defaults.
  const stamp = { ...patch, updated_at: new Date().toISOString(), updated_by: user.id };
  const updated = await admin.from("place_payment_settings").update(stamp).eq("place_id", placeId).select("place_id");
  const { error } = updated.error || (updated.data?.length ?? 0) > 0
    ? updated
    : await admin.from("place_payment_settings").insert({ place_id: placeId, ...stamp });
  if (error) {
    // The SQL guards answer in their own words; say the owner's step.
    const refusal = guardRefusal(error.message);
    if (refusal) return json(refusal.body, refusal.status);
    return internal("place_payment_settings", error.message);
  }

  try {
    return json({ ok: true, settings: await readSettings(admin, placeId) });
  } catch (err) {
    return internal("reread", err);
  }
});

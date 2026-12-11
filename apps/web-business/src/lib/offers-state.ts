// What Offers reads as "on" (MESITA-4732), in one place: the Offers page and
// Monitor's off states both import these, so a Monitor page says "off"
// exactly when Offers does.

import type { PaymentSettings, PlacePayments } from "@/lib/business-api";

/** The vouchers Offers lists: Small and Big (Welcome gone for the MVP,
 *  MESITA-6212; Medium off sale, MESITA-6667). */
export const OFFERED_VOUCHER_KEYS = ["voucher_200", "voucher_5000"] as const;

/** The Stripe Account takes cards in the server's mode (MESITA-3599). */
export function stripeTakesCards(p: Pick<PlacePayments, "account" | "test_mode">): boolean {
  return p.account.charges_enabled && p.account.livemode === !p.test_mode;
}

/** Accept Prepayments reads On: both keys on and the Stripe Account takes cards. */
export function prepaymentsOn(settings: PaymentSettings, takesCards: boolean): boolean {
  return Boolean(settings.prepayments && settings.stripe_payments && takesCards);
}

/** Guests can buy a voucher now: Accept Prepayments on, one voucher on. */
export function vouchersLive(p: PlacePayments): boolean {
  // MESITA-5134: the server's one Prepay flag when it sends one.
  if (typeof p.vouchers_on_sale === "boolean") return p.vouchers_on_sale;
  const s = p.settings;
  return prepaymentsOn(s, stripeTakesCards(p)) && OFFERED_VOUCHER_KEYS.some((k) => Boolean(s[k]));
}

/** MESITA-5134: the package Mesita ships (the `cashback_defaults` seed), in
 *  basis points; what the Offers table shows when the server sent none. */
export const PACKAGE_SEED = {
  returning_bps: 500,
  small_bonus_bps: 1000,
  medium_bonus_bps: 2000,
  big_bonus_bps: 2000,
} as const;

/** THE PAY BILL SWITCH (MESITA-5605, Pato 2026-12-04: "Pay Bill is
 *  switchable per place"): the owner's switch on Offers › Visit Checkout. The
 *  stored key is `cash_payments`, the one that already meant "a bill can be
 *  paid here" (on at every place since MESITA-4752; the key keeps its name:
 *  renaming resets live config). Off, and service-bill-open opens no bill. */
export const PAY_BILL_KEY = "cash_payments" as const;

/** What the Pay Bill switch shows. Mesita's switch (`admin_pay_off`,
 *  MESITA-5557) sits above the owner's: while it is set the switch reads Off
 *  and is locked (`byMesita`), whatever the owner stored. */
export function payBillSwitch(settings: PaymentSettings): { on: boolean; byMesita: boolean } {
  const byMesita = settings.admin_pay_off === true;
  return { on: !byMesita && settings[PAY_BILL_KEY] === true, byMesita };
}

/** MESITA-5134: the offers a place turns on or off, one key each: Small
 *  and Big (Welcome gone for the MVP, MESITA-6212; Medium off sale, MESITA-6667). The rates are Mesita's, fixed for every place.
 *  CASHBACK OFF IN THE MVP (MESITA-5145): `loyalty_cards` is no longer a
 *  switch here; business-payment-set refuses it (`unknown_switch`). */
export const OFFER_KEYS = ["voucher_200", "voucher_5000"] as const;
export type OfferKey = (typeof OFFER_KEYS)[number];

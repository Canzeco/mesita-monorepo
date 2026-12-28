// business-payment-set's pure half (MESITA-5134): an offer switch's
// patch and the SQL guards' words as the owner's step. Tested by payment-offers.test.ts (moved from the function folder, MESITA-5448).

import { type OfferSwitchKey, type PaymentSettings, SELLING_VOUCHER_KEYS } from "./payments-settings.ts";
import { type MoneyVoucherKey, OFF_SALE_VOUCHERS } from "../wallet/money-state.ts";
import { type ContractView } from "./payments-terms.ts";
import { type StripeState } from "./payments-stripe-state.ts";

export const NEEDS_STRIPE = { ok: false, code: "needs_stripe", error: "Connect Stripe first: offers need an account that takes cards." };
const NEEDS_CONTRACT = { ok: false, code: "needs_contract", error: "Sign the Merchant agreement first." };
const NEEDS_NEW_CONTRACT = { ok: false, code: "needs_contract", error: "The Merchant agreement has a new version: sign it." };
const OFFERS_ON = { ok: false, code: "offers_on", error: "Turn the offers off first: they need card payments." };
/** MESITA-5145: the loyalty_cards guard's `cashback_off:`. */
const CASHBACK_OFF = { ok: false, code: "cashback_off", error: "Cashback is off in the MVP." };

/** The owner's Pay Bill switch, Business › Offers, Visit Checkout
 *  (MESITA-5605): the stored key that already meant "a bill can be paid
 *  here". Off refuses a new bill (readPayBillOff in _shared/bills/pay-bill-refusals.ts). */
export const PAY_BILL_KEY = "cash_payments";
/** That switch On while Mesita holds Pay Bill off at the place
 *  (`admin_pay_off`, MESITA-5557). */
const PAY_OFF_BY_MESITA = { ok: false, code: "pay_off_by_mesita", error: "Mesita switched Pay Bill off at this place." };

/** The refusal of one plain (non-offer) switch that needs no account read,
 *  or null: Accept Stripe Payments Off while an offer is on, and Pay Bill On
 *  under Mesita's switch (Off is always allowed). Pure. */
export function plainSwitchRefusal(current: PaymentSettings, key: string, on: boolean): Record<string, unknown> | null {
  if (key === "stripe_payments" && !on && anyOfferOn(current)) return OFFERS_ON;
  if (key === PAY_BILL_KEY && on && current.admin_pay_off === true) return PAY_OFF_BY_MESITA;
  return null;
}

/** A key this door refuses (400 unknown_switch, "This page
 *  changed"): `prepayments` is derived from the vouchers and
 *  `loyalty_cards` (Cashback) is off in the Prepay-only MVP
 *  (MESITA-5145), On or Off alike. Pure. */
export function retiredKey(key: unknown): boolean {
  return key === "prepayments" || key === "loyalty_cards";
}

/** A voucher that is off sale (OFF_SALE_VOUCHERS, money-state.ts) cannot be
 *  turned On (400 unknown_switch); Off is still taken, so a stale On can be
 *  cleared. No voucher is off sale since MESITA-8092 (Medium sells again),
 *  so today this refuses nothing. Pure. */
export function offSaleSwitchOn(key: unknown, enabled: unknown): boolean {
  return enabled === true && typeof key === "string" && OFF_SALE_VOUCHERS.has(key as MoneyVoucherKey);
}

/** PAY BILL IS ALWAYS ON (MESITA-7557, Pato 2026-12-20: "pay bill no se
 *  puede desactivar… porque tienes deuda"): guests who hold the place's
 *  credit spend it on the bill, so the owner can turn neither of its two
 *  stored switches Off: `cash_payments` (a bill can be opened at the place)
 *  and `pay_cards` (the part credit does not cover, by card). Refused 409
 *  pay_bill_always_on; On is still taken. Mesita's own `admin_pay_off` is
 *  another switch, untouched. Pure. */
export const ALWAYS_ON_KEYS = ["cash_payments", "pay_cards"] as const;
export function alwaysOnSwitchOff(key: unknown, enabled: unknown): boolean {
  return enabled === false && (ALWAYS_ON_KEYS as readonly unknown[]).includes(key);
}

/** The patch one offer switch writes, given the place's settings now: the
 *  switch itself; On also sets stripe_payments (vouchers and cashback need
 *  card payments on); `prepayments` follows the vouchers, On exactly while
 *  one of SELLING_VOUCHER_KEYS (Small, Medium, Big) is, in the same update. Pure. */
export function offerPatch(current: PaymentSettings, key: OfferSwitchKey, on: boolean): Record<string, boolean> {
  const patch: Record<string, boolean> = { [key]: on };
  if (on) patch.stripe_payments = true;
  const after = { ...current, [key]: on };
  patch.prepayments = SELLING_VOUCHER_KEYS.some((k) => after[k] === true);
  return patch;
}

/** The gate one offer switch passes, or the 409 body that refuses it. On
 *  needs the agreement at the current version first, then Stripe charging in
 *  the server's mode; Off needs nothing. Pure. */
export function offerGate(on: boolean, contract: () => ContractView, stripe: () => StripeState): Record<string, unknown> | null {
  if (!on) return null;
  const c = contract();
  if (!c.signed) return c.outdated ? NEEDS_NEW_CONTRACT : NEEDS_CONTRACT;
  if (stripe() !== "charging") return NEEDS_STRIPE;
  return null;
}

/** Any offer On here (Cashback or a voucher): Accept Stripe Payments must stay on. */
export function anyOfferOn(current: PaymentSettings): boolean {
  return current.loyalty_cards || SELLING_VOUCHER_KEYS.some((k) => current[k]);
}

/** A database error as the owner's step (409), or null for an unexpected one. */
export function guardRefusal(message: string): { status: 409; body: Record<string, unknown> } | null {
  if (message.includes("cashback_off")) return { status: 409, body: CASHBACK_OFF };
  if (message.includes("loyalty_cards_unsigned")) return { status: 409, body: NEEDS_CONTRACT };
  // The Stripe guard, extended to loyalty_cards (MESITA-5134), keeps the
  // `needs_stripe:` prefix; pgTAP pins it.
  if (message.includes("needs_stripe")) return { status: 409, body: NEEDS_STRIPE };
  return null;
}

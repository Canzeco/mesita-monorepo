// business-web-set-payment's pure half (MESITA-5134): an offer switch's
// patch and the SQL guards' words as the owner's step. Tested by offers.test.ts.

import { type ContractView, type OfferSwitchKey, type PaymentSettings, SELLING_VOUCHER_KEYS, type StripeState } from "../_shared/payments.ts";

export const NEEDS_STRIPE = { ok: false, code: "needs_stripe", error: "Connect Stripe first: offers need an account that takes cards." };
export const NEEDS_CONTRACT = { ok: false, code: "needs_contract", error: "Sign the credits agreement first." };
export const NEEDS_NEW_CONTRACT = { ok: false, code: "needs_contract", error: "The credits agreement changed: sign the new version." };
/** MESITA-5145: the loyalty_cards guard's `cashback_off:` (the old door during the deploy window). */
export const CASHBACK_OFF = { ok: false, code: "cashback_off", error: "Cashback is off in the MVP." };

/** A key this door no longer takes (400 unknown_switch, "This page
 *  changed"): `prepayments` is derived from the vouchers, `voucher_vip`
 *  stays off, and `loyalty_cards` (Cashback) is off in the Prepay-only MVP
 *  (MESITA-5145), On or Off alike. Pure. */
export function retiredKey(key: unknown): boolean {
  return key === "prepayments" || key === "voucher_vip" || key === "loyalty_cards";
}

/** The patch one offer switch writes, given the place's settings now: the
 *  switch itself; On also sets stripe_payments (vouchers and cashback need
 *  card payments on); `prepayments` follows the vouchers, On exactly while
 *  one of the four is, in the same update. Never voucher_vip. Pure. */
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

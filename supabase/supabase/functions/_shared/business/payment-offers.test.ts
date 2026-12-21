// MESITA-5134 (Pato's spec change, 2026-11-28: "each offer is its own
// per-place switch"): the business-payment-set door's pure half. Money
// and the place's live config, so pinned.
import { assertEquals } from "jsr:@std/assert@1";
import { OFFER_SWITCH_KEYS, type PaymentSettings, settingsFromRow } from "./payments-settings.ts";
import { contractViewOf, LOYALTY_CARDS_TERMS_VERSION } from "./payments-terms.ts";
import { type StripeState } from "./payments-stripe-state.ts";
import { alwaysOnSwitchOff, anyOfferOn, guardRefusal, offerGate, offerPatch, offSaleSwitchOn, retiredKey } from "./payment-offers.ts";

const OFF: PaymentSettings = { ...settingsFromRow(null), stripe_payments: false };
const SIGNED = contractViewOf({ signed_at: "2026-11-28T00:00:00Z", terms_version: LOYALTY_CARDS_TERMS_VERSION }, LOYALTY_CARDS_TERMS_VERSION);
const V1 = contractViewOf({ signed_at: "2026-11-10T00:00:00Z", terms_version: "draft-2026-11" }, LOYALTY_CARDS_TERMS_VERSION);
const NONE = contractViewOf(null, LOYALTY_CARDS_TERMS_VERSION);
const code = (b: Record<string, unknown> | null) => (b ? [b.code, b.error] : null);

Deno.test("each offer switch on needs the agreement at the current version, then Stripe charging", () => {
  for (const key of OFFER_SWITCH_KEYS) {
    const stripe = (s: StripeState) => () => s;
    assertEquals(code(offerGate(true, () => NONE, stripe("charging"))), ["needs_contract", "Sign the Commerce account first."], key);
    assertEquals(code(offerGate(true, () => V1, stripe("charging"))), ["needs_contract", "The Commerce account has new terms: sign the new version."], key);
    for (const s of ["none", "onboarding"] as const) {
      assertEquals(offerGate(true, () => SIGNED, stripe(s))?.code, "needs_stripe", `${key} ${s}`);
    }
    assertEquals(offerGate(true, () => SIGNED, stripe("charging")), null, key);
  }
  // Off needs nothing: neither read is even made.
  const boom = () => {
    throw new Error("read");
  };
  assertEquals(offerGate(false, boom, boom), null);
  // A v1 signature is live but not signed at this version (the guard accepts it; the door does not).
  assertEquals([V1.signed, V1.outdated, SIGNED.signed, NONE.outdated], [false, true, true, false]);
});

Deno.test("each offer is its own switch: the patch names only it, Accept Stripe Payments on the way on", () => {
  for (const key of OFFER_SWITCH_KEYS) {
    const on = offerPatch(OFF, key, true);
    assertEquals(on[key], true);
    assertEquals(on.stripe_payments, true);
    for (const other of OFFER_SWITCH_KEYS) if (other !== key) assertEquals(other in on, false, `${key} touched ${other}`);
    const off = offerPatch({ ...OFF, [key]: true, stripe_payments: true }, key, false);
    assertEquals(off[key], false);
    assertEquals("stripe_payments" in off, false, "off leaves Accept Stripe Payments alone");
  }
});

Deno.test("prepayments follows the vouchers in the same update; Cashback never turns it on", () => {
  assertEquals(offerPatch(OFF, "voucher_5000", true).prepayments, true);
  // Medium is off sale (MESITA-6667): its stored switch never turns Prepayments on.
  assertEquals(offerPatch(OFF, "voucher_1000", true).prepayments, false);
  assertEquals(offerPatch(OFF, "loyalty_cards", true).prepayments, false);
  const two = { ...OFF, voucher_200: true, voucher_5000: true, prepayments: true };
  assertEquals(offerPatch(two, "voucher_200", false).prepayments, true, "Big still sells");
  assertEquals(offerPatch({ ...OFF, voucher_5000: true, prepayments: true }, "voucher_5000", false).prepayments, false);
  assertEquals(offerPatch({ ...OFF, voucher_5000: true, prepayments: true }, "loyalty_cards", false).prepayments, true);
});

Deno.test("Accept Stripe Payments stays on while any offer is on (offers_on)", () => {
  assertEquals(anyOfferOn(OFF), false);
  // Medium is off sale (MESITA-6667): its stored switch is no offer.
  for (const key of OFFER_SWITCH_KEYS) assertEquals(anyOfferOn({ ...OFF, [key]: true }), key !== "voucher_1000", key);
  assertEquals(anyOfferOn({ ...OFF, pay_cards: true, cash_payments: true }), false);
});

Deno.test("the SQL guards' words map to the owner's step; the needs_stripe: prefix is the contract", () => {
  assertEquals(guardRefusal("needs_stripe: Offers, Mesita Payments and Mesita Prepayments need a Stripe account that takes cards"), {
    status: 409,
    body: { ok: false, code: "needs_stripe", error: "Connect Stripe first: offers need an account that takes cards." },
  });
  assertEquals(guardRefusal("loyalty_cards_unsigned: Offers need a signed credits agreement")?.body.code, "needs_contract");
  assertEquals(guardRefusal("deadlock detected"), null);
});

Deno.test("Medium is off sale (MESITA-6667): its switch turns Off, never On; every other switch is untouched", () => {
  assertEquals(offSaleSwitchOn("voucher_1000", true), true);
  assertEquals(offSaleSwitchOn("voucher_1000", false), false);
  for (const key of ["voucher_200", "voucher_5000", "stripe_payments", "cash_payments", "pay_cards", "bids"]) {
    assertEquals(offSaleSwitchOn(key, true), false, key);
  }
});

Deno.test("Cashback is off in the MVP: loyalty_cards is refused as a key, the guard's cashback_off: is the owner's words (MESITA-5145)", () => {
  assertEquals(retiredKey("loyalty_cards"), true);
  assertEquals(retiredKey("prepayments"), true);
  for (const key of ["voucher_200", "voucher_1000", "voucher_5000", "stripe_payments", "cash_payments", "pay_cards"]) {
    assertEquals(retiredKey(key), false, key);
  }
  assertEquals(guardRefusal("cashback_off: Cashback is off in the MVP")?.body.code, "cashback_off");
});

Deno.test("MESITA-7557: Pay Bill only turns On; every other switch still turns Off", () => {
  assertEquals(alwaysOnSwitchOff("pay_cards", false), true);
  assertEquals(alwaysOnSwitchOff("cash_payments", false), true);
  assertEquals(alwaysOnSwitchOff("pay_cards", true), false);
  assertEquals(alwaysOnSwitchOff("cash_payments", true), false);
  for (const key of ["voucher_200", "voucher_5000", "bids", "stripe_payments"]) {
    assertEquals(alwaysOnSwitchOff(key, false), false, key);
  }
});

// Business › Payments: the owner's money switches (place_settings) and their
// read (MESITA-3589). Split from payments.ts (MESITA-7042).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

// ── Settings ───────────────────────────────────────────────────────────────

/** The owner's on/off switches, in docs/places/place-states.md's order (MESITA-3589).
 *  `pay_cards` is Mesita Payments (MESITA-3396; the key is never renamed:
 *  renaming resets live config). `loyalty_cards` is Loyalty Cards (On only
 *  while a signed Loyalty Cards Agreement exists: SQL refuses otherwise).
 *  `cash_payments` is the owner's Pay Bill switch (MESITA-5605; Business ›
 *  Offers, Visit Checkout): on at every place since MESITA-4752, and Off
 *  refuses a new bill at the place (readPayBillOff, _shared/bills/pay-bill-refusals.ts).
 *  The key keeps its old name: renaming resets live config. `prepayments` is Mesita Prepayments
 *  (MESITA-3597): its own On/Off, needing Loyalty Cards (SQL) and a Stripe
 *  Account taking cards (the set EF). The three voucher switches are its sub-switches
 *  (which vouchers it sells) and need Loyalty Cards On (SQL refuses
 *  otherwise). */
export const PAYMENT_KEYS = [
  // MESITA-3946: Accept Stripe Payments, over pay_cards and prepayments.
  "stripe_payments",
  "loyalty_cards",
  "cash_payments",
  "pay_cards",
  "prepayments",
  "voucher_200",
  "voucher_1000",
  "voucher_5000",
  // MESITA-6542: Payments › Bids, whether the place takes guest bids
  // (default On). A plain switch: no contract or Stripe gate to turn it On;
  // a bid checks the Stripe account at send and again at Accept.
  "bids",
  // MESITA-5727/5828: "Is this your guest?" is on every checkout; no switch.
] as const;
export type PaymentKey = (typeof PAYMENT_KEYS)[number];

/** The settings that need the place's Stripe account to take cards before
 *  they turn On (MESITA-3599): Mesita Payments,
 *  Mesita Prepayments (MESITA-3597) and its three voucher switches, and
 *  Cashback (loyalty_cards). Cash Payments never does. */
const NEEDS_STRIPE_KEYS = [
  // MESITA-5134: Cashback (loyalty_cards) needs Stripe charging too.
  "loyalty_cards",
  "pay_cards",
  "prepayments",
  "voucher_200",
  "voucher_1000",
  "voucher_5000",
] as const;
export function needsStripe(key: string): boolean {
  return (NEEDS_STRIPE_KEYS as readonly string[]).includes(key);
}

/** THE OFFER SWITCHES (MESITA-5134, Pato's spec change 2026-11-28: "each
 *  offer is its own per-place switch"): Cashback (`loyalty_cards`) and the
 *  three voucher switches, each On/Off by itself; the rates are the package's, the
 *  same everywhere. Turning any of them On needs the credits agreement at the
 *  current version and the Stripe account charging, and sets Accept Stripe
 *  Payments. `prepayments` is derived (On while any voucher is), never a key
 *  of its own. */
export const OFFER_SWITCH_KEYS = [
  "loyalty_cards",
  "voucher_200",
  "voucher_1000",
  "voucher_5000",
] as const;
export type OfferSwitchKey = (typeof OFFER_SWITCH_KEYS)[number];
export function isOfferSwitchKey(v: unknown): v is OfferSwitchKey {
  return typeof v === "string" && (OFFER_SWITCH_KEYS as readonly string[]).includes(v);
}
/** The voucher switches that sell; `prepayments` is On exactly while one is.
 *  MESITA-6514: Welcome's switch left the schema (MESITA-6212 took it off
 *  sale), so it is no key, no column read and no offer.
 *  MESITA-6667: Medium is off sale for the MVP, so its stored switch
 *  (voucher_1000, still a column) neither keeps Prepayments on nor counts
 *  as an offer. */
export const SELLING_VOUCHER_KEYS = ["voucher_200", "voucher_5000"] as const;

export function isPaymentKey(v: unknown): v is PaymentKey {
  return typeof v === "string" && (PAYMENT_KEYS as readonly string[]).includes(v);
}

/** MESITA-5557: Mesita's switches above the owner's, columns of the same
 *  row. Never a PAYMENT_KEY: the owner's set door (business-payment-set)
 *  cannot write them; admin-place-offers-set is their one writer. Every
 *  settings read carries them, so moneyState applies them on every surface. */
const ADMIN_OFF_KEYS = ["admin_vouchers_off", "admin_pay_off"] as const;
export type AdminOffKey = (typeof ADMIN_OFF_KEYS)[number];

/** Every column a settings read selects. */
export const SETTINGS_COLUMNS = [...PAYMENT_KEYS, ...ADMIN_OFF_KEYS].join(", ");

/** The admin pair is optional in the type (a hand-built settings object
 *  need not name it; absent reads not set); settingsFromRow always sets it.
 *  `voucher_welcome` is no column since MESITA-6514: settingsFromRow sets it
 *  false, so every answer that carries settings still names it Off for a
 *  shipped phone build, and moneyState (which lists it as an off-sale
 *  catalog key) reads it. */
export type PaymentSettings = Record<PaymentKey, boolean> & { voucher_welcome: boolean } & Partial<Record<AdminOffKey, boolean>>;

/** No row = everything Off (MESITA-3599, Pato: "neither Mesita Pay nor
 *  Mesita Payments can be enabled without the Stripe Account"): Mesita Payments
 *  is On only when the row says `true`, which the set EF and SQL allow only
 *  once the place's Stripe account takes cards. */
export function settingsFromRow(row: Partial<Record<PaymentKey | AdminOffKey, unknown>> | null): PaymentSettings {
  // MESITA-6514: Welcome's switch is no column; it reads Off everywhere.
  // MESITA-6517: a literal key, not `out.voucher_welcome = …`, so the
  // dropped-column guard (which reads an assigned key as a patch column)
  // can pin the dropped column.
  const out = { voucher_welcome: false } as PaymentSettings;
  for (const k of PAYMENT_KEYS) out[k] = row?.[k] === true;
  // Mesita's switches (MESITA-5557): set only by an explicit true.
  for (const k of ADMIN_OFF_KEYS) out[k] = row?.[k] === true;
  // Accept Stripe Payments defaults On, as its column (MESITA-3946): only an
  // explicit false turns it off. The card switches under it still read Off.
  out.stripe_payments = row?.stripe_payments !== false;
  // Bids default On, as their column (MESITA-6542), on a place's row; no row
  // is everything Off.
  out.bids = row ? row.bids !== false : false;
  return out;
}

export async function readSettings(admin: SupabaseClient, placeId: string): Promise<PaymentSettings> {
  const { data, error } = await admin.from("place_settings").select(SETTINGS_COLUMNS)
    .eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_settings: ${error.message}`);
  return settingsFromRow(data as Partial<Record<PaymentKey, unknown>> | null);
}

// Money constants and arithmetic (MESITA-3302). Server only: clients never
// compute a price, a bonus or a fee; they show what an EF answered.
//
// Mesita's fee is 5% of what the guest pays on a voucher and on a bill paid
// by card through Mesita, and on the price of an accepted bid: one rate
// (a bid's was 10% until MESITA-7647)
// (MESITA_FEE_BPS_VOUCHER / MESITA_FEE_BPS_BILL / MESITA_FEE_BPS_BID; Pato,
// 2026-12-11, MESITA-6699 / MESITA-6725). Each row records its fee when it
// opens (application_fee_cents; a voucher's computed in fee.ts alone,
// voucherFeeCents, MESITA-5610; a card bill's and a bid's by their SQL
// twins). The fee is taken AT THE CHARGE, never billed later (Pato,
// 2026-12-13, MESITA-6768): the guest's charge on the place's account
// carries it as Stripe's application_fee_amount, so the place receives the
// price less the fee; Stripe's card fee is paid by the account's payer
// (FEE_PAYER, fee.ts: the place on today's accounts). The one switch that
// turns collection on is money_config.collect_fee (fee.ts), off until a live
// test passes. Every number is integer centavos; a rate is basis points,
// rounded down.

import { isZeroDecimalCurrency, moneyLabel } from "../core/money-label.ts";
import { type MoneyVoucherKey, SPECIAL_PRICE_OF, type SpecialVoucherKey, type StandardVoucherKey, voucherKindOf } from "./money-state.ts";

/** Mesita's fee on a voucher purchase, in basis points: 5% of the price,
 *  never of the bonus (Pato, 2026-12-11, MESITA-6725). Taken at the charge
 *  (MESITA-6768). Changing it is a PR, never a knob; cashback_defaults'
 *  voucher fee column holds the same number under a CHECK. */
export const MESITA_FEE_BPS_VOUCHER = 500;

/** Mesita's fee on a bill paid by card through Mesita, in basis points: 5%
 *  of the card part of the bill, never of the tip or the credit part
 *  (MESITA-6725). A bill paid with credit or at the table carries none.
 *  pay_bill_accept_card writes the same number on the row; taken at the
 *  card charge (MESITA-6768, bills/bill-card.ts). Shown on Business ›
 *  Payments (MESITA-6713). Changing it is a PR. */
export const MESITA_FEE_BPS_BILL = 500;

/** Mesita's fee on a bid, in basis points: 5% of what the guest paid, the
 *  same rate as a voucher and a card bill (Pato, 2026-12-21, MESITA-7647:
 *  "the fees must always be 5%, no matter what, even on bids"; it was 10%).
 *  Taken at the charge (MESITA-6768, wallet/bid-charge.ts).
 *  wallet_bid_accept_open writes the same number. */
export const MESITA_FEE_BPS_BID = 500;

/** The fallback currency when a place's is unknown. Each place's own is
 *  places.currency, set from its country (MESITA-3913). */
export const MONEY_CURRENCY = "mxn";

/** Stripe's minimum for a direct charge, per currency, in the ledger's
 *  hundredths [MX$10 estimated, confirm on MESITA-3280; the rest are
 *  Stripe's own floors, roughly half a US dollar]. */
export const MIN_CHARGE_CENTS: Record<string, number> = {
  mxn: 10_00, usd: 50, cad: 50, eur: 50, gbp: 30, brl: 50, jpy: 50_00, cop: 2_000_00, clp: 500_00, pen: 2_00,
};

/** EVERY LEDGER AMOUNT IS IN HUNDREDTHS (MESITA-3923), even for a currency
 *  with no cents: ¥1,000 is 100000 here, so every screen formats the same.
 *  Stripe wants a zero-decimal currency (yen, Chilean pesos, and the rest of
 *  Stripe's list, MESITA-5889) in whole units, so the amount is converted
 *  only at the Stripe boundary, both ways. The list is the one money
 *  format's, so a label and a conversion never disagree. */
function isZeroDecimal(currency: string | null | undefined): boolean {
  return isZeroDecimalCurrency(currency);
}
/** A ledger amount as Stripe's `amount` (whole units for yen, rounded). */
export function toStripeAmount(cents: number, currency: string | null | undefined): number {
  return isZeroDecimal(currency) ? Math.round(cents / 100) : Math.round(cents);
}
/** Stripe's `amount` back in the ledger's hundredths. */
export function fromStripeAmount(amount: number, currency: string | null | undefined): number {
  return isZeroDecimal(currency) ? amount * 100 : amount;
}

/** A country's currency (MESITA-3913, all ten since MESITA-3923),
 *  lowercase as the ledger stores it. TWIN of public.currency_for_country. */
const EUROZONE = ["AT", "BE", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PT", "SK", "SI", "ES"] as const;
const COUNTRY_CURRENCY: Record<string, string> = {
  MX: "mxn", US: "usd", CA: "cad", GB: "gbp", BR: "brl", CO: "cop", CL: "clp", PE: "pen", JP: "jpy",
  ...Object.fromEntries(EUROZONE.map((c) => [c, "eur"])),
};
export function currencyForCountry(country: string | null | undefined): string | null {
  return country ? COUNTRY_CURRENCY[country.toUpperCase()] ?? null : null;
}

/** The Stripe Connect country for a place: its own country when it uses
 *  this currency, else the currency's home (EUR: Spain). */
const CURRENCY_HOME: Record<string, string> = {
  mxn: "MX", usd: "US", cad: "CA", gbp: "GB", brl: "BR", cop: "CO", clp: "CL", pen: "PE", jpy: "JP", eur: "ES",
};
export function countryForCurrency(currency: string | null | undefined, placeCountry?: string | null): string {
  const cur = (currency ?? "").toLowerCase();
  if (placeCountry && currencyForCountry(placeCountry) === cur) return placeCountry.toUpperCase();
  return CURRENCY_HOME[cur] ?? "MX";
}

/** The most one credit-only payment may ask for (MESITA-3304), MX$100,000
 *  [estimated]. An input guard against a typo, never a product limit: a
 *  guest cannot hold more credit than was bought, and the RPC refuses more
 *  than spendable anyway. Above it the EF answers 400 above_cap. */
export const MAX_PAYMENT_INPUT_CENTS = 100_000_00;

/** `cents * bps / 10000`, rounded down to the cent. */
export function bps(cents: number, rateBps: number): number {
  return Math.floor((cents * rateBps) / 10000);
}

/** The bonus wait, every voucher (MESITA-4214): the bonus lands this long
 *  after the charge. What the guest paid is spendable at once (MESITA-5145,
 *  Pato 2026-11-28: "The prepaid amount is usable right away; the bonus
 *  unlocks after three hours"), so buying at the table never unlocks the
 *  bonus at once. */
export const BONUS_WAIT_SEC = 3 * 60 * 60;

/** The bonus wait of a won bid: 3 hours after the charge, the same as a
 *  voucher's (Pato, 2026-12-22, MESITA-7662: "credits now, bonus later"; it
 *  was 1 hour, MESITA-6760). A guest with the bill already in hand has no
 *  reason to bid to cut it. */
export const BID_BONUS_WAIT_SEC = BONUS_WAIT_SEC;

// ── Special vouchers' configuration (MESITA-7718) ──────────────────────────

/** app_config.special_config, one row for every place: the bonus a Special
 *  voucher carries and the part of each Special sale the place keeps, both
 *  in basis points of the price. Mesita's share is the rest (fee.ts
 *  specialShareCents). A purchase stores its own bonus and share when it
 *  opens, so a change here never reprices one already opened. */
export type SpecialConfig = { bonus_bps: number; place_share_bps: number };

/** The seed and the fallback: +33.33% bonus, the place keeps 10%. TWIN of
 *  the column's default in SQL. */
export const SPECIAL_CONFIG_DEFAULT: SpecialConfig = { bonus_bps: 3333, place_share_bps: 1000 };

const wholeWithin = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** The stored blob as numbers. A missing or bad number reads the default,
 *  one number at a time: the bonus is 0 to 100% and the place's share 0 to
 *  100% of the price. wallet_open_purchase recomputes both from the same
 *  row and refuses a purchase that disagrees. Pure. */
export function specialConfigFrom(raw: unknown): SpecialConfig {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  return {
    bonus_bps: wholeWithin(o.bonus_bps, 0, 10000) ? o.bonus_bps : SPECIAL_CONFIG_DEFAULT.bonus_bps,
    place_share_bps: wholeWithin(o.place_share_bps, 0, 10000) ? o.place_share_bps : SPECIAL_CONFIG_DEFAULT.place_share_bps,
  };
}

type VoucherEntry = {
  /** What the guest pays, in centavos. */
  price_cents: number;
  /** The bonus on top, in basis points of the price: the fallback when the
   *  cashback_defaults row is missing (MESITA-5134). */
  bonus_bps: number;
  /** Open vouchers are bought in advance; earned ones are given on a rule. */
  kind: "open" | "earned";
  /** How long after the charge what the guest paid turns Available: 0, at
   *  once (MESITA-5145). */
  available_after_sec: number;
  /** How long after the charge the bonus turns Available: BONUS_WAIT_SEC
   *  (MESITA-5145). */
  bonus_after_sec: number;
};

/** ONE PACKAGE FOR EVERY PLACE (Pato, 2026-11-28, MESITA-5134: "only one
 *  package fits all"; "Small: 100 · Medium: 1,000 · Big: 10,000", "10% 15%
 *  50%"): Small +5 %, Medium +10 %, Big +20 % (Pato, 2026-12-27, MESITA-8092:
 *  three vouchers sell; no cashback, so `returning_bps` is stored and paid
 *  by nothing). The live numbers are the
 *  cashback_defaults row, edited in Admin › Offers for every place at once
 *  (range and ladder CHECKs in SQL); these are its seed and the fallback when
 *  the row is missing. pgTAP pins the seed to the same four. */
export const OFFER_PACKAGE = {
  returning_bps: 500,
  small_bonus_bps: 500,
  medium_bonus_bps: 1000,
  big_bonus_bps: 2000,
} as const;

/** What the guest paid is spendable at once, so a voucher bought at the
 *  table can pay that bill (MESITA-5145 reverses MESITA-5134's rule 4); the
 *  bonus lands BONUS_WAIT_SEC later, so it never pays that bill. The
 *  history of every number lives in git; purchases keep their stored price
 *  and bonus, so receipts never read this catalog. */
export const VOUCHER_CATALOG = {
  voucher_200: { price_cents: 200_00, bonus_bps: OFFER_PACKAGE.small_bonus_bps, kind: "open", available_after_sec: 0, bonus_after_sec: BONUS_WAIT_SEC },
  voucher_1000: { price_cents: 500_00, bonus_bps: OFFER_PACKAGE.medium_bonus_bps, kind: "open", available_after_sec: 0, bonus_after_sec: BONUS_WAIT_SEC },
  voucher_5000: { price_cents: 2_000_00, bonus_bps: OFFER_PACKAGE.big_bonus_bps, kind: "open", available_after_sec: 0, bonus_after_sec: BONUS_WAIT_SEC },
  // MESITA-7718: a Special voucher sells at its Standard size's price
  // (SPECIAL_PRICE_OF) with special_config's bonus; these are the seed and
  // the fallback. The same timing: paid at once, the bonus 3 hours later.
  special_small: { price_cents: 200_00, bonus_bps: SPECIAL_CONFIG_DEFAULT.bonus_bps, kind: "open", available_after_sec: 0, bonus_after_sec: BONUS_WAIT_SEC },
  special_big: { price_cents: 2_000_00, bonus_bps: SPECIAL_CONFIG_DEFAULT.bonus_bps, kind: "open", available_after_sec: 0, bonus_after_sec: BONUS_WAIT_SEC },
} satisfies Record<MoneyVoucherKey, VoucherEntry>;

/** THE ONE TABLE OF SIZES (MESITA-5134): each voucher key, the size the
 *  guest sees and its multiplier of the currency's base. The keys keep their
 *  names (a renamed key resets live config): voucher_200 sells MX$200,
 *  voucher_1000 MX$500 and voucher_5000 MX$2,000. Every surface reads this,
 *  never the number in a key's name.
 *  MEDIUM'S MULTIPLIER PRICES NOTHING (MESITA-8092): MX$500 is 2.5 times
 *  Small and the multiplier column is a whole number, so Medium's price is
 *  typed per currency (VOUCHER_CURRENCY_LIST `medium`). Its 5 stays as the
 *  twin of cashback_defaults.medium_price_mult, a number the row keeps only
 *  for its ladder CHECK (Small <= Medium <= Big). */
export type VoucherSize = "small" | "medium" | "big";
export const VOUCHER_SIZES: Record<StandardVoucherKey, { size: VoucherSize; multiplier: number }> = {
  voucher_200: { size: "small", multiplier: 1 },
  voucher_1000: { size: "medium", multiplier: 5 },
  voucher_5000: { size: "big", multiplier: 10 },
};

/** The Standard voucher whose price and size a key has: itself, or a Special
 *  voucher's size (MESITA-7718). Pure. */
export function pricedAs(key: MoneyVoucherKey): StandardVoucherKey {
  return voucherKindOf(key) === "special" ? SPECIAL_PRICE_OF[key as SpecialVoucherKey] : key as StandardVoucherKey;
}

/** A price per Standard voucher, per currency (lower case), in centavos. A
 *  Special voucher has no price of its own: it reads its size's
 *  (voucherPriceCents). */
export type VoucherPriceTable = Record<string, Record<StandardVoucherKey, number>>;

/** Voucher prices per currency (MESITA-3914). Each place sells in its own
 *  currency (places.currency, MESITA-3913); a currency missing here sells
 *  none. The bonus and the wait are the package's, the same everywhere.
 *  Filled from VOUCHER_CURRENCY_LIST below: Small is the base and Big the
 *  base times VOUCHER_SIZES' multiplier (×10); Medium is its own typed
 *  price (MESITA-8092).
 *  MESITA-5551: THE LIVE PRICES ARE CONFIGURATION, the package row
 *  (cashback_defaults.voucher_prices_cents, MESITA-6354); this
 *  table is its seed and the fallback when the row or a number is missing.
 *  Which currencies sell stays here, in code. */
export const VOUCHER_PRICE_CENTS: VoucherPriceTable = {};

/** The currencies that sell vouchers (MESITA-3919). `small` is the base,
 *  Small's price in whole units: MX$200, US$10, CA$10 (MESITA-6667,
 *  MX$20 ≈ US$1); Big is 10× it. `medium` is Medium's own price in whole
 *  units: MX$500, US$25, CA$25 (Pato, 2026-12-27, MESITA-8092). */
// THREE SINCE MESITA-3943 (Pato, 2026-11-14: "just leave mex and usa and
// canada"): the launch countries. Europe, the UK and Japan wait (tax work:
// reverse-charge fee invoices, DAC7, voucher VAT); Brazil is outside Stripe's
// Managed Risk; Colombia, Chile and Peru have no Stripe accounts.
export const VOUCHER_CURRENCY_LIST: readonly { code: string; country: string; small: number; medium: number }[] = [
  { code: "MXN", country: "Mexico", small: 200, medium: 500 },
  { code: "USD", country: "United States", small: 10, medium: 25 },
  { code: "CAD", country: "Canada", small: 10, medium: 25 },
];

for (const r of VOUCHER_CURRENCY_LIST) {
  const s = r.small * 100;
  VOUCHER_PRICE_CENTS[r.code.toLowerCase()] = {
    voucher_200: s * VOUCHER_SIZES.voucher_200.multiplier,
    // Explicit cents, never Small times a multiplier (MESITA-8092).
    voucher_1000: r.medium * 100,
    voucher_5000: s * VOUCHER_SIZES.voucher_5000.multiplier,
  };
}

/** The voucher's price in this currency, null where vouchers aren't sold
 *  (a currency outside VOUCHER_PRICE_CENTS). `prices` is the stored table
 *  (voucherPricesFrom, MESITA-5551); absent, or missing a number, the code's
 *  seed answers. */
export function voucherPriceCents(key: MoneyVoucherKey, currency: string = MONEY_CURRENCY, prices?: VoucherPriceTable | null): number | null {
  const cur = currency.toLowerCase();
  // MESITA-7718: special_small sells at Small's price, special_big at Big's.
  const priced = pricedAs(key);
  const seed = VOUCHER_PRICE_CENTS[cur]?.[priced];
  if (seed === undefined) return null;
  const stored = prices?.[cur]?.[priced];
  return isWholePositive(stored) ? stored : seed;
}

/** The range a stored base (centavos) and a stored multiplier may take:
 *  TWIN of the CHECKs on public.cashback_defaults
 *  (20261206100000_voucher_prices_config.sql). */
export const VOUCHER_BASE_MIN_CENTS = 100;
export const VOUCHER_BASE_MAX_CENTS = 1_000_000;
export const VOUCHER_PRICE_MULT_MAX = 1000;

/** THE MOST ONE VOUCHER MAY COST (MESITA-5586): Stripe refuses a charge above
 *  99,999,999 in the currency's smallest unit, and the two ranges above alone
 *  would let a base × multiplier reach ten times that. Every currency that
 *  sells (VOUCHER_CURRENCY_LIST) has two decimals, so the ledger's centavos
 *  are Stripe's unit. TWIN of cashback_defaults_voucher_price_cap_check
 *  (20261208120000_voucher_price_cap.sql). */
export const VOUCHER_PRICE_MAX_CENTS = 99_999_999;

const isWholePositive = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

/** Each voucher's multiplier column on the package row (MESITA-5551). */
export const VOUCHER_PRICE_MULT_FIELDS = {
  voucher_200: "small_price_mult",
  voucher_1000: "medium_price_mult",
  voucher_5000: "big_price_mult",
} as const satisfies Record<StandardVoucherKey, string>;
type VoucherPriceMultField = (typeof VOUCHER_PRICE_MULT_FIELDS)[StandardVoucherKey];

/** The package row's price columns as they are stored (MESITA-5551). */
export type VoucherPriceRow = {
  /** The base (Small's price) per currency, lower case, in centavos. */
  voucher_base_cents?: unknown;
  small_price_mult?: unknown;
  medium_price_mult?: unknown;
  big_price_mult?: unknown;
  /** MESITA-6354: each voucher's typed price per currency, centavos
   *  ({ mxn: { voucher_200, voucher_1000, voucher_5000 }, ... }). When a
   *  currency's three are stored, they are its prices; the base and the
   *  multipliers are read only where they are not. */
  voucher_prices_cents?: unknown;
};

/** The price configuration as numbers (MESITA-5586): the base per selling
 *  currency (lower case, centavos) and the three multipliers, in the row's own
 *  column names. */
export type VoucherPriceConfig = { voucher_base_cents: Record<string, number> } & Record<VoucherPriceMultField, number>;

const VOUCHER_KEYS = Object.keys(VOUCHER_SIZES) as StandardVoucherKey[];
const SIZE_NAME: Record<VoucherSize, string> = { small: "Small", medium: "Medium", big: "Big" };

/** The stored price configuration (MESITA-5586): for every currency that
 *  sells (never one the row adds) the stored base, and the three stored
 *  multipliers. A missing row, or a missing or out-of-range number, reads the
 *  code's own (VOUCHER_CURRENCY_LIST, VOUCHER_SIZES), one number at a time.
 *  Pure. */
export function voucherPriceConfigFrom(row: VoucherPriceRow | null | undefined): VoucherPriceConfig {
  const bases = row?.voucher_base_cents && typeof row.voucher_base_cents === "object" && !Array.isArray(row.voucher_base_cents)
    ? row.voucher_base_cents as Record<string, unknown>
    : {};
  const out = { voucher_base_cents: {} } as VoucherPriceConfig;
  for (const r of VOUCHER_CURRENCY_LIST) {
    const cur = r.code.toLowerCase();
    const stored = bases[cur];
    out.voucher_base_cents[cur] = isWholePositive(stored) && stored >= VOUCHER_BASE_MIN_CENTS && stored <= VOUCHER_BASE_MAX_CENTS ? stored : r.small * 100;
  }
  for (const k of VOUCHER_KEYS) {
    const m = row?.[VOUCHER_PRICE_MULT_FIELDS[k]];
    out[VOUCHER_PRICE_MULT_FIELDS[k]] = isWholePositive(m) && m <= VOUCHER_PRICE_MULT_MAX ? m : VOUCHER_SIZES[k].multiplier;
  }
  return out;
}

/** The live price table from the package row (MESITA-5551): for every
 *  currency that sells (VOUCHER_CURRENCY_LIST, never one the row adds), the
 *  typed prices (MESITA-6354) and, only where a currency has no valid typed
 *  row, the stored base times Small's and Big's stored multipliers. A
 *  missing row, or a missing or out-of-range number, reads the code's own
 *  (VOUCHER_CURRENCY_LIST, VOUCHER_SIZES), so with no stored price the table
 *  is exactly today's prices. MESITA-5586: a stored base × multiplier above
 *  VOUCHER_PRICE_MAX_CENTS (the CHECK refuses it) reads the code's price for
 *  that voucher, never a charge Stripe would refuse.
 *  MESITA-8092: in that fallback Medium is the code's own price, held
 *  between Small's and Big's; medium_price_mult prices nothing. Pure. */
export function voucherPricesFrom(row: VoucherPriceRow | null | undefined): VoucherPriceTable {
  const config = voucherPriceConfigFrom(row);
  const typed = typedVoucherPricesFrom(row?.voucher_prices_cents);
  const out: VoucherPriceTable = {};
  for (const r of VOUCHER_CURRENCY_LIST) {
    const cur = r.code.toLowerCase();
    // MESITA-6354: the typed prices of Admin › Pricing win.
    const t = typed[cur];
    if (t) {
      out[cur] = { voucher_200: t.voucher_200, voucher_1000: t.voucher_1000, voucher_5000: t.voucher_5000 };
      continue;
    }
    const byMult = (k: StandardVoucherKey): number => {
      const price = config.voucher_base_cents[cur] * config[VOUCHER_PRICE_MULT_FIELDS[k]];
      return price <= VOUCHER_PRICE_MAX_CENTS ? price : VOUCHER_PRICE_CENTS[cur][k];
    };
    const small = byMult("voucher_200");
    const big = byMult("voucher_5000");
    const medium = VOUCHER_PRICE_CENTS[cur].voucher_1000;
    out[cur] = { voucher_200: small, voucher_1000: small > big ? medium : Math.min(Math.max(medium, small), big), voucher_5000: big };
  }
  return out;
}

/** The three vouchers Admin › Pricing prices (MESITA-6354). */
export const PRICED_VOUCHERS = ["voucher_200", "voucher_1000", "voucher_5000"] as const;
export type PricedVoucher = (typeof PRICED_VOUCHERS)[number];
export type TypedVoucherPrices = Record<string, Record<PricedVoucher, number>>;

/** The stored typed prices, per selling currency, only where all three are
 *  whole, within Stripe's floor and cap, and Small ≤ Medium ≤ Big (the
 *  row's CHECK); any other currency is left out (it reads base ×
 *  multiplier). Pure. */
export function typedVoucherPricesFrom(raw: unknown): TypedVoucherPrices {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const out: TypedVoucherPrices = {};
  for (const r of VOUCHER_CURRENCY_LIST) {
    const cur = r.code.toLowerCase();
    const row = src[cur];
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const p = row as Record<string, unknown>;
    const ok = PRICED_VOUCHERS.every((k) => isWholePositive(p[k]) && (p[k] as number) >= (MIN_CHARGE_CENTS[cur] ?? 1) && (p[k] as number) <= VOUCHER_PRICE_MAX_CENTS);
    if (!ok) continue;
    const t = { voucher_200: p.voucher_200 as number, voucher_1000: p.voucher_1000 as number, voucher_5000: p.voucher_5000 as number };
    if (t.voucher_200 > t.voucher_1000 || t.voucher_1000 > t.voucher_5000) continue;
    out[cur] = t;
  }
  return out;
}

/** The typed-price rules on a whole table, or the first one broken in a
 *  sentence Admin shows as is (MESITA-6354). Pure; TWIN of
 *  internal.voucher_prices_valid plus Stripe's minimum charge: exactly the
 *  selling currencies, each with Small, Medium and Big as whole hundredths
 *  from Stripe's minimum to its cap, Small ≤ Medium ≤ Big. */
export function voucherPricesRuleBroken(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "The voucher prices must name each selling currency.";
  const src = raw as Record<string, unknown>;
  const selling = VOUCHER_CURRENCY_LIST.map((r) => r.code.toLowerCase());
  for (const cur of Object.keys(src)) if (!selling.includes(cur)) return `${cur.toUpperCase()} does not sell vouchers.`;
  for (const cur of selling) {
    const row = src[cur];
    if (!row || typeof row !== "object" || Array.isArray(row)) return `Every voucher needs a price in ${cur.toUpperCase()}.`;
    const p = row as Record<string, unknown>;
    for (const k of Object.keys(p)) if (!(PRICED_VOUCHERS as readonly string[]).includes(k)) return `${k} is not a voucher on sale.`;
    for (const k of PRICED_VOUCHERS) {
      const v = p[k];
      const name = SIZE_NAME[VOUCHER_SIZES[k].size];
      if (typeof v !== "number" || !Number.isInteger(v)) return `${name} in ${cur.toUpperCase()} must be a whole number of cents.`;
      const floor = MIN_CHARGE_CENTS[cur] ?? 1;
      if (v < floor) return `${name} in ${cur.toUpperCase()} must be at least ${moneyLabel(floor, cur)}, Stripe's minimum charge.`;
      if (v > VOUCHER_PRICE_MAX_CENTS) return `${name} in ${cur.toUpperCase()} must be at most ${moneyLabel(VOUCHER_PRICE_MAX_CENTS, cur)}, the most Stripe charges.`;
    }
    if ((p.voucher_200 as number) > (p.voucher_1000 as number)) return `Small in ${cur.toUpperCase()} must cost at most Medium.`;
    if ((p.voucher_1000 as number) > (p.voucher_5000 as number)) return `Medium in ${cur.toUpperCase()} must cost at most Big.`;
  }
  return null;
}

/** The package as the catalog reads it (the cashback_defaults row): each
 *  voucher's bonus in basis points (MESITA-5134), a missing key reads the
 *  catalog's fallback; and `prices`, the stored price table (MESITA-5551),
 *  absent reads the code's seed. One object, so every reader that already
 *  takes the bonuses prices from configuration too. */
export type VoucherBonusBps = Partial<Record<StandardVoucherKey, number>> & {
  prices?: VoucherPriceTable | null;
  /** MESITA-7718: special_config as read for this request; absent reads the
   *  default. Only a Special key reads it. */
  special?: SpecialConfig | null;
};

/** The bonus on this voucher, in basis points. A Special voucher's is
 *  special_config's, the same for both sizes (MESITA-7718). */
export function voucherBonusBps(key: MoneyVoucherKey, bonus?: VoucherBonusBps | null): number {
  if (voucherKindOf(key) === "special") return bonus?.special?.bonus_bps ?? SPECIAL_CONFIG_DEFAULT.bonus_bps;
  return bonus?.[key as StandardVoucherKey] ?? VOUCHER_CATALOG[key].bonus_bps;
}

export function voucherBonusCents(key: MoneyVoucherKey, currency: string = MONEY_CURRENCY, bonus?: VoucherBonusBps | null): number {
  return bps(voucherPriceCents(key, currency, bonus?.prices) ?? 0, voucherBonusBps(key, bonus));
}

/** The best bonus among the vouchers a place sells now, as a whole percent
 *  for the list card's "Prepay N%" pill (MESITA-3312); null when it sells
 *  none. The client prints it, never computes it. */
export function vouchersUpToPct(sell: readonly MoneyVoucherKey[], bonus?: VoucherBonusBps | null): number | null {
  let best = 0;
  for (const key of sell) best = Math.max(best, voucherBonusBps(key, bonus));
  return best > 0 ? Math.floor(best / 100) : null;
}

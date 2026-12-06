// THE PACKAGE'S RULES, NAMED BEFORE A SAVE (MESITA-5134). The server owns
// them (range CHECKs on `cashback_defaults` equal to the credits agreement's
// ceilings, the ladder, and admin-cashback-defaults-save' 400
// `invalid_package`); this only says the broken rule beside its number so
// Save is not a guess. A plain module: actions.ts is "use server" and may
// export only async functions.

import { money } from "@/lib/format";

/** The five numbers, in basis points. Stored as `returning_bps` for the
 *  cashback (a renamed key resets live config). */
export type CashbackDefaults = {
  returning_bps: number;
  welcome_bonus_bps: number;
  small_bonus_bps: number;
  medium_bonus_bps: number;
  big_bonus_bps: number;
};
export type PackageField = keyof CashbackDefaults;
export const PACKAGE_FIELDS: readonly PackageField[] = ["returning_bps", "welcome_bonus_bps", "small_bonus_bps", "medium_bonus_bps", "big_bonus_bps"];

/** MESITA-5138: the four sizes Admin › Offers' voucher sales table and
 *  dispute alert read, Welcome first (MESITA-4645). */
export type VoucherSize = "welcome" | "small" | "medium" | "big";
export const VOUCHER_SIZES: readonly VoucherSize[] = ["welcome", "small", "medium", "big"];

/** The package Mesita ships (the seed row): 5% · +50 · +10 · +15 · +50. */
export const PACKAGE_SEED: CashbackDefaults = {
  returning_bps: 500,
  welcome_bonus_bps: 5000,
  small_bonus_bps: 1000,
  medium_bonus_bps: 1500,
  big_bonus_bps: 5000,
};

const pct = (bps: number) => `${bps / 100}%`;

/** Each number's broken rule, in the server's words (packageRuleBroken in
 *  supabase/functions/_shared/wallet/cashback.ts); empty when it saves.
 *  CASHBACK OFF IN THE MVP (MESITA-5145): the Cashback row has no input, so
 *  the one rule that ties it to an editable number, cashback below Small's
 *  bonus, is named on the Small row, where the operator can fix it. */
export function packageRuleErrors(d: CashbackDefaults): Partial<Record<PackageField, string>> {
  const out: Partial<Record<PackageField, string>> = {};
  const names: Record<PackageField, string> = {
    returning_bps: "Cashback",
    welcome_bonus_bps: "Welcome's bonus",
    small_bonus_bps: "Small's bonus",
    medium_bonus_bps: "Medium's bonus",
    big_bonus_bps: "Big's bonus",
  };
  for (const k of PACKAGE_FIELDS) {
    if (!Number.isInteger(d[k])) out[k] = `${names[k]} must be a whole number of basis points.`;
  }
  if (!out.returning_bps && (d.returning_bps < 100 || d.returning_bps > 1000)) out.returning_bps = "Cashback must be between 1% and 10%.";
  for (const k of ["welcome_bonus_bps", "small_bonus_bps", "medium_bonus_bps", "big_bonus_bps"] as const) {
    if (!out[k] && (d[k] < 0 || d[k] > 5000)) out[k] = `${names[k]} must be between 0% and 50%.`;
  }
  if (!out.returning_bps && !out.small_bonus_bps && d.returning_bps >= d.small_bonus_bps) {
    out.small_bonus_bps = `Small's bonus must be above the stored cashback, ${pct(d.returning_bps)}.`;
  }
  if (!out.welcome_bonus_bps && d.welcome_bonus_bps < d.small_bonus_bps) out.welcome_bonus_bps = `Welcome's bonus must be at least Small's (${pct(d.small_bonus_bps)}).`;
  if (!out.medium_bonus_bps && d.medium_bonus_bps < d.small_bonus_bps) out.medium_bonus_bps = `Medium's bonus must be at least Small's (${pct(d.small_bonus_bps)}).`;
  if (!out.big_bonus_bps && d.big_bonus_bps < d.medium_bonus_bps) out.big_bonus_bps = `Big's bonus must be at least Medium's (${pct(d.medium_bonus_bps)}).`;
  return out;
}

/** Each voucher's bonus field in the package. */
const BONUS_FIELD: Record<string, PackageField> = {
  voucher_welcome: "welcome_bonus_bps",
  voucher_200: "small_bonus_bps",
  voucher_1000: "medium_bonus_bps",
  voucher_5000: "big_bonus_bps",
};
const COST_NAME: Record<string, string> = { voucher_welcome: "Welcome", voucher_200: "Small", voucher_1000: "Medium", voucher_5000: "Big" };

/** WHAT A VOUCHER COSTS THE PLACE (MESITA-5145), from the one global row:
 *  "Big: the guest pays MX$10,000 and gets MX$15,000 to spend. The bonus
 *  costs the place MX$5,000 at menu prices." Prices are the catalog's MXN
 *  line; a voucher without one is skipped. */
export function voucherCostLines(
  d: CashbackDefaults,
  vouchers: readonly { key: string; prices: Record<string, { price_cents: number }> }[],
): { key: string; text: string }[] {
  return vouchers.flatMap((v) => {
    const field = BONUS_FIELD[v.key];
    const price = v.prices.MXN?.price_cents;
    if (!field || !price) return [];
    const bonus = Math.floor((price * d[field]) / 10000);
    return [{
      key: v.key,
      text: `${COST_NAME[v.key]}: the guest pays ${money(price, "MXN")} and gets ${money(price + bonus, "MXN")} to spend. The bonus costs the place ${money(bonus, "MXN")} at menu prices.`,
    }];
  });
}

/** Anything else the server sends is dropped; a missing field reads the seed. */
export function readDefaults(d: Partial<Record<PackageField, unknown>> | null | undefined): CashbackDefaults | null {
  if (!d) return null;
  const out = { ...PACKAGE_SEED };
  for (const k of PACKAGE_FIELDS) {
    const v = Number(d[k]);
    if (d[k] != null && Number.isFinite(v)) out[k] = v;
  }
  return out;
}

// ── THE VOUCHER PRICES (MESITA-5586) ──────────────────────────────────────
// The four prices are configuration (MESITA-5551): a base per currency times
// a multiplier per voucher, on the same row as the bonuses. The server owns
// the rules (voucherPriceRuleBroken in _shared/wallet/money.ts, the row's
// CHECKs, and admin-cashback-defaults-save's 400 `invalid_prices`); this only
// says the broken rule beside its number before a save, from the limits the
// server sent (`price_limits`), so no number is copied here.

/** The four multiplier fields, Welcome first. */
export const PRICE_MULT_FIELDS = ["welcome_price_mult", "small_price_mult", "medium_price_mult", "big_price_mult"] as const;
export type PriceMultField = (typeof PRICE_MULT_FIELDS)[number];
export const PRICE_MULT_NAME: Record<PriceMultField, string> = {
  welcome_price_mult: "Welcome",
  small_price_mult: "Small",
  medium_price_mult: "Medium",
  big_price_mult: "Big",
};

/** The stored prices, in the save's own shape: the base per currency in
 *  cents (lower-case code) and the four multipliers. */
export type VoucherPriceConfig = { voucher_base_cents: Record<string, number> } & Record<PriceMultField, number>;

/** The save's ranges and Stripe's cap, as the server sent them.
 *  `base_floor_cents` (MESITA-5634) is Stripe's minimum charge per currency
 *  (lower-case code), the least a base may be; empty from an older server. */
export type VoucherPriceLimits = { base_min_cents: number; base_max_cents: number; mult_max: number; price_max_cents: number; base_floor_cents: Record<string, number> };

/** The order the currencies are listed in (MESITA-5634): the stored base is
 *  a jsonb object, which answers its keys sorted (CAD, MXN, USD) after a
 *  save, so the order is never read from the object. */
const CURRENCY_ORDER = ["mxn", "usd", "cad"];
/** A configuration's currencies: MXN, USD, CAD, then any other by code. */
export function priceCurrencies(c: VoucherPriceConfig): string[] {
  const rank = (cur: string) => (CURRENCY_ORDER.includes(cur) ? CURRENCY_ORDER.indexOf(cur) : CURRENCY_ORDER.length);
  return Object.keys(c.voucher_base_cents).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** The least a currency's base may be: the range's minimum, or Stripe's
 *  minimum charge when that is more. */
export function baseMinCents(cur: string, l: VoucherPriceLimits): number {
  return Math.max(l.base_min_cents, l.base_floor_cents[cur] ?? 0);
}

const whole = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);

/** The server's `price_config`, or null when it sent none or a broken one
 *  (an older build, or a failed read): the card stays read-only. */
export function readPriceConfig(v: unknown): VoucherPriceConfig | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const bases = r.voucher_base_cents;
  if (!bases || typeof bases !== "object" || Array.isArray(bases)) return null;
  const entries = Object.entries(bases as Record<string, unknown>);
  if (entries.length === 0 || !entries.every(([, c]) => whole(c))) return null;
  if (!PRICE_MULT_FIELDS.every((f) => whole(r[f]))) return null;
  return {
    voucher_base_cents: Object.fromEntries(entries) as Record<string, number>,
    welcome_price_mult: r.welcome_price_mult as number,
    small_price_mult: r.small_price_mult as number,
    medium_price_mult: r.medium_price_mult as number,
    big_price_mult: r.big_price_mult as number,
  };
}

/** The server's `price_limits`, or null when it sent none. */
export function readPriceLimits(v: unknown): VoucherPriceLimits | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const keys = ["base_min_cents", "base_max_cents", "mult_max", "price_max_cents"] as const;
  if (!keys.every((k) => whole(r[k]) && (r[k] as number) > 0)) return null;
  const floor = r.base_floor_cents && typeof r.base_floor_cents === "object" && !Array.isArray(r.base_floor_cents) ? Object.entries(r.base_floor_cents as Record<string, unknown>) : [];
  return {
    base_min_cents: r.base_min_cents as number,
    base_max_cents: r.base_max_cents as number,
    mult_max: r.mult_max as number,
    price_max_cents: r.price_max_cents as number,
    base_floor_cents: Object.fromEntries(floor.filter(([, v]) => whole(v) && (v as number) > 0)) as Record<string, number>,
  };
}

/** The limits under the price table, each in its own currency (MESITA-5829,
 *  no amount without one): "Base prices: MX$10 to MX$10,000, US$1 to
 *  US$10,000. No price may pass MX$999,999.99 or US$999,999.99, the most
 *  Stripe charges." A base's floor is the higher of the limit and Stripe's
 *  least charge in that currency. */
export function priceLimitsText(currencies: readonly string[], l: VoucherPriceLimits): string {
  const ranges = currencies.map((cur) => `${money(baseMinCents(cur, l), cur)} to ${money(l.base_max_cents, cur)}`).join(", ");
  const caps = currencies.map((cur) => money(l.price_max_cents, cur)).join(" or ");
  return currencies.length ? `Base prices: ${ranges}. No price may pass ${caps}, the most Stripe charges.` : "";
}

/** True when the two configurations hold the same numbers. */
export function samePrices(a: VoucherPriceConfig, b: VoucherPriceConfig): boolean {
  const curs = new Set([...Object.keys(a.voucher_base_cents), ...Object.keys(b.voucher_base_cents)]);
  for (const c of curs) if (a.voucher_base_cents[c] !== b.voucher_base_cents[c]) return false;
  return PRICE_MULT_FIELDS.every((f) => a[f] === b[f]);
}

/** Each number's broken rule, in the server's words; empty when it saves.
 *  Keys: `base:<currency>` for a base, the field's name for a multiplier. A
 *  price above the cap is named beside the multiplier that makes it. */
export function voucherPriceErrors(c: VoucherPriceConfig, l: VoucherPriceLimits): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [cur, b] of Object.entries(c.voucher_base_cents)) {
    if (!whole(b)) out[`base:${cur}`] = `The ${cur.toUpperCase()} base price must be a whole number of cents.`;
    else {
      // The same minimum the footnote prints (priceLimitsText, MESITA-5889):
      // the range's, or Stripe's least charge when that is more.
      const min = baseMinCents(cur, l);
      const why = min > l.base_min_cents ? ", the least Stripe charges," : "";
      if (b < min || b > l.base_max_cents) {
        out[`base:${cur}`] = `The ${cur.toUpperCase()} base price must be between ${money(min, cur)}${why} and ${money(l.base_max_cents, cur)}.`;
      }
    }
  }
  for (const f of PRICE_MULT_FIELDS) {
    if (!whole(c[f]) || c[f] < 1 || c[f] > l.mult_max) out[f] = `${PRICE_MULT_NAME[f]}'s multiplier must be a whole number between 1 and ${l.mult_max}.`;
  }
  if (!out.small_price_mult && !out.medium_price_mult && c.small_price_mult > c.medium_price_mult) out.small_price_mult = "Small's multiplier must be at most Medium's.";
  if (!out.medium_price_mult && !out.big_price_mult && c.medium_price_mult > c.big_price_mult) out.medium_price_mult = "Medium's multiplier must be at most Big's.";
  for (const f of PRICE_MULT_FIELDS) {
    if (out[f]) continue;
    for (const [cur, b] of Object.entries(c.voucher_base_cents)) {
      if (out[`base:${cur}`]) continue;
      const price = b * c[f];
      if (price > l.price_max_cents) {
        out[f] = `${PRICE_MULT_NAME[f]} in ${cur.toUpperCase()} would cost ${money(price, cur)}: a price must be at most ${money(l.price_max_cents, cur)}, the most Stripe charges.`;
        break;
      }
    }
  }
  return out;
}

// THE PACKAGE'S RULES, NAMED BEFORE A SAVE (MESITA-5134). The server owns
// them (range CHECKs on `cashback_defaults` equal to the credits agreement's
// ceilings, the ladder, and admin-web-save-cashback-defaults' 400
// `invalid_package`); this only says the broken rule beside its number so
// Save is not a guess. A plain module: actions.ts is "use server" and may
// export only async functions.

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

/** Each number's broken rule, in the server's words; empty when it saves. */
export function packageRuleErrors(d: CashbackDefaults): Partial<Record<PackageField, string>> {
  const out: Partial<Record<PackageField, string>> = {};
  if (d.returning_bps < 100 || d.returning_bps > 1000) out.returning_bps = "Cashback must be between 1% and 10%.";
  else if (d.returning_bps >= d.small_bonus_bps) out.returning_bps = `Cashback must be below Small's bonus (${pct(d.small_bonus_bps)}).`;
  const names: [PackageField, string][] = [
    ["welcome_bonus_bps", "Welcome"],
    ["small_bonus_bps", "Small"],
    ["medium_bonus_bps", "Medium"],
    ["big_bonus_bps", "Big"],
  ];
  for (const [k, name] of names) {
    if (d[k] < 0 || d[k] > 5000) out[k] = `${name}'s bonus must be between 0% and +50%.`;
  }
  if (!out.welcome_bonus_bps && d.welcome_bonus_bps < d.small_bonus_bps) out.welcome_bonus_bps = "Welcome's bonus must be at least Small's.";
  if (!out.medium_bonus_bps && d.medium_bonus_bps < d.small_bonus_bps) out.medium_bonus_bps = "Medium's bonus must be at least Small's.";
  if (!out.big_bonus_bps && d.big_bonus_bps < d.medium_bonus_bps) out.big_bonus_bps = "Big's bonus must be at least Medium's.";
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

/** "MX$10,000": whole pesos as the cost line prints them. */
function wholeMx(cents: number): string {
  const n = (Math.round(cents) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return `MX$${n}`;
}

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
      text: `${COST_NAME[v.key]}: the guest pays ${wholeMx(price)} and gets ${wholeMx(price + bonus)} to spend. The bonus costs the place ${wholeMx(bonus)} at menu prices.`,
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

// Cashback (MESITA-4698). ONE LINE SINCE MESITA-5124; ONE PACKAGE FOR EVERY
// PLACE SINCE MESITA-5134 (Pato, 2026-11-28: "only one package fits all").
// docs/vouchers/catalog-and-prices.md.
//
// A paid bill earns credit at the place at ONE rate, the first bill here
// like every later one. The rate and the four voucher bonuses live once, in
// the cashback_defaults row, which Admin › Pricing edits for every place at
// once (admin-pricing-save); every reader here reads that row
// for every place. The place's own columns (place_cashback_settings) are
// parked, never read: per-place numbers come back by pointing these readers
// at them again. The rate lives in `returning_bps` and a new bill's line is
// "returning" (a renamed key resets live config); the retired `welcome_bps`
// column is dropped, and the one wire shape that still carries it
// (placeCashbackFor) writes a literal 0 so old readers parse. VIP is deleted (MESITA-5455): its two rate columns are
// neither read nor written here. Loyalty Cards (the Offers switch) is
// the only off: a rate is never 0. Earned on the part not paid with credit
// (never the tip), Pending 1 hour, only where Loyalty Cards is On, at most
// MX$1,000 a bill (MESITA-4831). The SQL function pay_bill_pay is
// the one writer; this file reads and validates the package and says what a
// bill would earn.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  OFFER_PACKAGE,
  type VoucherBonusBps,
  type VoucherPriceRow,
  voucherPricesFrom,
  type VoucherPriceTable,
} from "./money.ts";

/** The package's ceilings and ladder (MESITA-5134, the credits agreement
 *  v2's ceilings). TWIN of the CHECKs on public.cashback_defaults
 *  (20261128230000_offers_one_package.sql): each bonus 0..+50 %, cashback
 *  1..10 % and below Small's bonus, Welcome ≥ Small, Small ≤ Medium ≤ Big. */
export const PACKAGE_BONUS_MAX_BPS = 5000;
const PACKAGE_CASHBACK_MIN_BPS = 100;
const PACKAGE_CASHBACK_MAX_BPS = 1000;

/** MESITA-4831: the most one bill earns (SQL: visit_cashback_cap_cents). */
export const CASHBACK_CAP_CENTS = 100_000;

/** The line a bill falls in. The VIP two are deleted (MESITA-5455; retired
 *  since MESITA-5072, no entry ever named them in production). */
type CashbackLine = "welcome" | "returning";

export type CashbackRates = {
  /** The one Cashback rate, every bill (MESITA-5124). */
  returning_bps: number;
  /** The bonus each voucher gives, in basis points of its price: the
   *  package's (MESITA-5134): Small 10 %, Big 20 %; Medium 20 %, off sale
   *  (MESITA-6667). */
  small_bonus_bps: number;
  medium_bonus_bps: number;
  big_bonus_bps: number;
  /** The Welcome voucher's bonus (the guest's first Small here), 50 %. */
  welcome_bonus_bps: number;
};

/** MESITA-4762: each voucher bonus field and its voucher. */
const VOUCHER_BONUS_FIELDS = {
  welcome_bonus_bps: "voucher_welcome",
  small_bonus_bps: "voucher_200",
  medium_bonus_bps: "voucher_1000",
  big_bonus_bps: "voucher_5000",
} as const;
type VoucherBonusField = keyof typeof VOUCHER_BONUS_FIELDS;

/** The package's bonuses as the voucher catalog reads them; `prices`
 *  (readVoucherPrices, MESITA-5551) rides with them, so the catalog prices
 *  from configuration wherever it already reads the bonuses. */
export function voucherBonusFrom(r: Partial<Pick<CashbackRates, VoucherBonusField>> | null | undefined, prices?: VoucherPriceTable | null): VoucherBonusBps {
  const out: VoucherBonusBps = prices ? { prices } : {};
  if (!r) return out;
  for (const [field, key] of Object.entries(VOUCHER_BONUS_FIELDS) as Array<[VoucherBonusField, (typeof VOUCHER_BONUS_FIELDS)[VoucherBonusField]]>) {
    if (typeof r[field] === "number") out[key] = r[field];
  }
  return out;
}

/** The columns every rates read selects. */
export const CASHBACK_RATE_COLUMNS = "returning_bps, small_bonus_bps, medium_bonus_bps, big_bonus_bps, welcome_bonus_bps";

/** The last fallback: cashback_defaults' seed (the package, MESITA-5134),
 *  read when the row is missing. */
export const CASHBACK_DEFAULTS: CashbackRates = {
  returning_bps: OFFER_PACKAGE.returning_bps,
  welcome_bonus_bps: OFFER_PACKAGE.welcome_bonus_bps,
  small_bonus_bps: OFFER_PACKAGE.small_bonus_bps,
  medium_bonus_bps: OFFER_PACKAGE.medium_bonus_bps,
  big_bonus_bps: OFFER_PACKAGE.big_bonus_bps,
};

/** The five numbers Admin › Offers saves. */
export const PACKAGE_FIELDS = ["returning_bps", "welcome_bonus_bps", "small_bonus_bps", "medium_bonus_bps", "big_bonus_bps"] as const;
export type PackageField = (typeof PACKAGE_FIELDS)[number];
type PackageRates = Record<PackageField, number>;

const pctText = (bps: number) => `${bps / 100}%`;

/** The package's ceilings and ladder on five numbers, or the first rule
 *  broken in a sentence Admin shows as is. Pure; TWIN of the SQL CHECKs. */
export function packageRuleBroken(p: PackageRates): string | null {
  const names: Record<PackageField, string> = {
    returning_bps: "Cashback",
    welcome_bonus_bps: "Welcome's bonus",
    small_bonus_bps: "Small's bonus",
    medium_bonus_bps: "Medium's bonus",
    big_bonus_bps: "Big's bonus",
  };
  for (const f of PACKAGE_FIELDS) {
    if (!Number.isInteger(p[f])) return `${names[f]} must be a whole number of basis points.`;
  }
  if (p.returning_bps < PACKAGE_CASHBACK_MIN_BPS || p.returning_bps > PACKAGE_CASHBACK_MAX_BPS) {
    return `Cashback must be between ${pctText(PACKAGE_CASHBACK_MIN_BPS)} and ${pctText(PACKAGE_CASHBACK_MAX_BPS)}.`;
  }
  for (const f of ["welcome_bonus_bps", "small_bonus_bps", "medium_bonus_bps", "big_bonus_bps"] as const) {
    if (p[f] < 0 || p[f] > PACKAGE_BONUS_MAX_BPS) return `${names[f]} must be between 0% and ${pctText(PACKAGE_BONUS_MAX_BPS)}.`;
  }
  // MESITA-6354: cashback is gone, so Small's bonus no longer has to exceed it.
  if (p.welcome_bonus_bps < p.small_bonus_bps) return `Welcome's bonus must be at least Small's (${pctText(p.small_bonus_bps)}).`;
  if (p.medium_bonus_bps < p.small_bonus_bps) return `Medium's bonus must be at least Small's (${pctText(p.small_bonus_bps)}).`;
  if (p.big_bonus_bps < p.medium_bonus_bps) return `Big's bonus must be at least Medium's (${pctText(p.medium_bonus_bps)}).`;
  return null;
}

/** The line a new bill falls in (MESITA-5124, one line): always
 *  "returning", a first bill here included. Pure (mirrors pay_bill_quote and
 *  pay_bill_pay). */
export function cashbackLine(): CashbackLine {
  return "returning";
}

function rateFor(rates: CashbackRates, line: CashbackLine): number {
  if (line === "returning") return rates.returning_bps;
  // A retired line (Welcome) earns nothing new.
  return 0;
}

/** What a bill earns: the rate on the part not paid with credit (no tip),
 *  rounded down, at most CASHBACK_CAP_CENTS a bill (MESITA-4831). Pure (mirrors pay_bill_pay). */
export function cashbackCents(rates: CashbackRates, line: CashbackLine, earnCents: number): number {
  const bps = rateFor(rates, line);
  if (bps <= 0 || earnCents <= 0) return 0;
  return Math.min(Math.floor((earnCents * bps) / 10000), CASHBACK_CAP_CENTS);
}

/** The rates a place gives now: the package, the cashback_defaults row,
 *  for every place (MESITA-5134). `placeId` stays so per-place numbers can
 *  come back without touching a caller. */
export async function readCashbackRates(admin: SupabaseClient, _placeId: string): Promise<CashbackRates> {
  return await readCashbackDefaults(admin);
}

/** MESITA-4700: the package (cashback_defaults, one row) that Admin set;
 *  the code's literals when the row is missing (the same fallback as
 *  place_cashback_rates). */
export async function readCashbackDefaults(admin: SupabaseClient): Promise<CashbackRates> {
  const { data, error } = await admin
    .from("cashback_defaults")
    .select(CASHBACK_RATE_COLUMNS)
    .eq("id", true)
    .maybeSingle();
  if (error) throw new Error(`cashback_defaults: ${error.message}`);
  return data ? (data as unknown as CashbackRates) : { ...CASHBACK_DEFAULTS };
}

// ── THE VOUCHER PRICES (MESITA-5551) ──────────────────────────────────────
// Pato, 2026-12-04 (Genesis B1, point 9): "the four prices are global
// configuration, editable without a deploy". They live on the package row
// beside the bonuses: a base per currency (voucher_base_cents) and one
// multiplier per voucher. Every read is fresh, so a saved price is the price
// at the next read. Read on its own, never with the rates, so the rates'
// shape (which several screens receive whole) does not change.

/** The price columns of the package row. */
export const VOUCHER_PRICE_COLUMNS = "voucher_base_cents, welcome_price_mult, small_price_mult, medium_price_mult, big_price_mult, voucher_prices_cents";

/** The package row's price columns. A failed read THROWS (a buy never falls
 *  back to a price the configuration replaced), except the one case where
 *  the columns are not there yet (42703: this code deployed before its
 *  migration), which answers null: the seed, today's prices. */
async function readVoucherPriceRow(admin: SupabaseClient): Promise<VoucherPriceRow | null> {
  const { data, error } = await admin.from("cashback_defaults").select(VOUCHER_PRICE_COLUMNS).eq("id", true).maybeSingle();
  if (error) {
    if (error.code === "42703") {
      console.warn("[cashback] voucher_price_columns_missing", error.message);
      return null;
    }
    throw new Error(`cashback_defaults prices: ${error.message}`);
  }
  return data as VoucherPriceRow | null;
}

/** The live price table: the package row's, the code's seed where the row
 *  or a number is missing. Throws as readVoucherPriceRow does. */
export async function readVoucherPrices(admin: SupabaseClient): Promise<VoucherPriceTable> {
  return voucherPricesFrom(await readVoucherPriceRow(admin));
}

/** Several places' rates at once: the package for each (one read). */
export async function readCashbackRatesMany(admin: SupabaseClient, placeIds: string[]): Promise<Map<string, CashbackRates>> {
  const out = new Map<string, CashbackRates>();
  if (placeIds.length === 0) return out;
  const defaults = await readCashbackDefaults(admin);
  for (const id of placeIds) out.set(id, { ...defaults });
  return out;
}

/** A place's visit offer as the guest screens read it (MESITA-4698,
 *  MESITA-4702): the rates and the line this caller's next bill falls in
 *  ("returning" for every signed-in guest since MESITA-5124; null signed
 *  out). Null where the read fails (logged; no rate beats a wrong one) or
 *  where Loyalty Cards is Off (no credit is born there). */
export async function placeCashbackFor(
  admin: SupabaseClient,
  args: { placeId: string; consumerId: string | null; livemode: boolean; loyaltyCards: boolean; who: string },
): Promise<(CashbackRates & { welcome_bps: 0; line: CashbackLine | null }) | null> {
  try {
    const rates = await readCashbackRates(admin, args.placeId);
    if (!args.loyaltyCards) return null;
    // welcome_bps: the place screens parse it (place-profile's PlaceMoney);
    // the column is gone, so the wire says 0 as it always has.
    return { ...rates, welcome_bps: 0, line: args.consumerId ? cashbackLine() : null };
  } catch (err) {
    console.error(`[${args.who}] cashback`, err instanceof Error ? err.message : String(err));
    return null;
  }
}

// ── THE PREVIEW ORDER (MESITA-5158) ───────────────────────────────────────
// Pato, 2026-11-28: "first the welcome if available, then medium if
// available, then small if available, then big available … add that
// configuration to decide which item must be shown at the top". One order
// for every place, on the package row (cashback_defaults.preview_order),
// edited from Admin › Offers › Prepay preview. The server only CARRIES it in
// every `offers` object; the client's `previewVoucherOf` applies it (after
// Welcome takes Small's place). Read on its own, never with the rates, so a
// missing column or a failed read never fails a rates read or a buy.

/** The four voucher keys in today's fixed order (PREVIEW_ORDER,
 *  money-state.ts): the seed and every fallback. */
// BIG FIRST SINCE MESITA-6667 (two vouchers sell, Small and Big; Big does
// the job Medium did, so a card says its +20%).
export const DEFAULT_PREVIEW_ORDER = ["voucher_welcome", "voucher_5000", "voucher_200", "voucher_1000"] as const;
export type PreviewOrderKey = (typeof DEFAULT_PREVIEW_ORDER)[number];

/** The saved order, or DEFAULT_PREVIEW_ORDER when the read fails or the row
 *  holds no usable order (logged). Never throws. */
export async function readPreviewOrder(admin: SupabaseClient): Promise<PreviewOrderKey[]> {
  try {
    const { data, error } = await admin.from("cashback_defaults").select("preview_order").eq("id", true).maybeSingle();
    if (error) throw new Error(error.message);
    const order = previewOrderFrom((data as { preview_order?: unknown } | null)?.preview_order);
    return order ?? [...DEFAULT_PREVIEW_ORDER];
  } catch (err) {
    console.error("[cashback] preview_order_read_failed", err instanceof Error ? err.message : String(err));
    return [...DEFAULT_PREVIEW_ORDER];
  }
}

/** A permutation of the four keys, else null (the DB's CHECK, twice). */
export function previewOrderFrom(v: unknown): PreviewOrderKey[] | null {
  if (!Array.isArray(v) || v.length !== DEFAULT_PREVIEW_ORDER.length) return null;
  const keys = new Set<string>(DEFAULT_PREVIEW_ORDER);
  const seen = new Set<string>();
  for (const k of v) {
    if (typeof k !== "string" || !keys.has(k) || seen.has(k)) return null;
    seen.add(k);
  }
  return v as PreviewOrderKey[];
}

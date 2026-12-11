// Cashback (MESITA-4698). ONE LINE SINCE MESITA-5124; ONE PACKAGE FOR EVERY
// PLACE SINCE MESITA-5134 (Pato, 2026-11-28: "only one package fits all").
// docs/vouchers/catalog-and-prices.md.
//
// A paid bill earns credit at the place at ONE rate, the first bill here
// like every later one. The rate and the four voucher bonuses live once, in
// the cashback_defaults row, which Admin › Offers edits for every place at
// once (admin-cashback-defaults-save); every reader here reads that row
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
  MIN_CHARGE_CENTS,
  OFFER_PACKAGE,
  VOUCHER_CURRENCY_LIST,
  VOUCHER_PRICE_MULT_FIELDS,
  type VoucherBonusBps,
  type VoucherPriceConfig,
  voucherPriceConfigFrom,
  type VoucherPriceRow,
  voucherPriceRuleBroken,
  voucherPricesFrom,
  type VoucherPriceTable,
} from "./money.ts";

/** The package's ceilings and ladder (MESITA-5134, the credits agreement
 *  v2's ceilings). TWIN of the CHECKs on public.cashback_defaults
 *  (20261128230000_offers_one_package.sql): each bonus 0..+50 %, cashback
 *  1..10 % and below Small's bonus, Welcome ≥ Small, Small ≤ Medium ≤ Big. */
export const PACKAGE_BONUS_MAX_BPS = 5000;
export const PACKAGE_CASHBACK_MIN_BPS = 100;
export const PACKAGE_CASHBACK_MAX_BPS = 1000;

export const CASHBACK_WAIT_SEC = 60 * 60;
/** MESITA-4831: the most one bill earns (SQL: visit_cashback_cap_cents). */
export const CASHBACK_CAP_CENTS = 100_000;

/** The line a bill falls in. The VIP two are deleted (MESITA-5455; retired
 *  since MESITA-5072, no entry ever named them in production). */
export type CashbackLine = "welcome" | "returning";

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
export const VOUCHER_BONUS_FIELDS = {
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
export type PackageRates = Record<PackageField, number>;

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

/** Admin's package save (admin-cashback-defaults-save, MESITA-5134):
 *  the five numbers, each optional (absent keeps `saved`'s), checked whole
 *  against the ceilings and the ladder; `invalid_package` names the rule.
 *  An older console's welcome_bps, cap_cents, story_reward_cents, visit_mechanism or VIP rates
 *  (MESITA-5455: the VIP columns are never written) are ignored. Pure. */
export function readCashbackInput(
  body: Record<string, unknown>,
  saved?: Partial<PackageRates> | null,
):
  | { ok: true; rates: PackageRates }
  | { ok: false; code: "invalid_package"; error: string } {
  const merged = {} as PackageRates;
  for (const f of PACKAGE_FIELDS) {
    const v = body[f] === undefined ? saved?.[f] ?? CASHBACK_DEFAULTS[f] : body[f];
    if (typeof v !== "number" || !Number.isFinite(v)) return { ok: false, code: "invalid_package", error: `${f} must be a number of basis points.` };
    merged[f] = v;
  }
  const broken = packageRuleBroken(merged);
  if (broken) return { ok: false, code: "invalid_package", error: broken };
  return { ok: true, rates: merged };
}

/** The line a new bill falls in (MESITA-5124, one line): always
 *  "returning", a first bill here included. Pure (mirrors pay_bill_quote and
 *  pay_bill_pay). */
export function cashbackLine(): CashbackLine {
  return "returning";
}

export function rateFor(rates: CashbackRates, line: CashbackLine): number {
  if (line === "returning") return rates.returning_bps;
  // A retired line (Welcome) earns nothing new.
  return 0;
}

/** The place's one Cashback rate. */
export function maxCashbackBps(rates: Pick<CashbackRates, "returning_bps">): number {
  return Math.max(rates.returning_bps, 0);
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

/** The stored base per currency and the four stored multipliers (MESITA-5586):
 *  what Admin › Offers edits and admin-voucher-prices-get answers. Throws as
 *  readVoucherPriceRow does. */
export async function readVoucherPriceConfig(admin: SupabaseClient): Promise<VoucherPriceConfig> {
  return voucherPriceConfigFrom(await readVoucherPriceRow(admin));
}

/** The stored prices with the row's own stamp, in ONE read (MESITA-5634):
 *  what a price save is judged against and what its write is conditional on.
 *  `updatedAt` is the row's `updated_at` exactly as stored (every save of the
 *  package writes it), null when there is no row yet (or its price columns
 *  are not there yet): only then may the save insert. Throws as
 *  readVoucherPriceRow does. */
export async function readVoucherPriceState(admin: SupabaseClient): Promise<{ config: VoucherPriceConfig; updatedAt: string | null }> {
  const { data, error } = await admin.from("cashback_defaults").select(`${VOUCHER_PRICE_COLUMNS}, updated_at`).eq("id", true).maybeSingle();
  if (error) {
    if (error.code === "42703") {
      console.warn("[cashback] voucher_price_columns_missing", error.message);
      return { config: voucherPriceConfigFrom(null), updatedAt: null };
    }
    throw new Error(`cashback_defaults prices: ${error.message}`);
  }
  const row = data as (VoucherPriceRow & { updated_at?: unknown }) | null;
  return { config: voucherPriceConfigFrom(row), updatedAt: typeof row?.updated_at === "string" && row.updated_at ? row.updated_at : null };
}

/** THE PRICE STAMP (MESITA-5634): the stored prices themselves, as one opaque
 *  string. admin-voucher-prices-get answers it (`price_stamp`) and a price
 *  save sends it back (`expected_price_stamp`); a save whose stamp is not the
 *  stored prices' answers 409 and writes nothing, so a page never saves over
 *  prices it has not shown. It is made of the prices, not of the row's
 *  `updated_at`, because the bonuses, the order and the fee are saved on the
 *  same row from the same page: saving one of those must not refuse the next
 *  price save. Currencies in VOUCHER_CURRENCY_LIST's order. Pure. */
export function voucherPriceStamp(c: VoucherPriceConfig): string {
  const bases = VOUCHER_CURRENCY_LIST.map((r) => `${r.code.toLowerCase()}=${c.voucher_base_cents[r.code.toLowerCase()]}`);
  const mults = Object.values(VOUCHER_PRICE_MULT_FIELDS).map((f) => c[f]);
  return `v1:${bases.join(",")}:${mults.join(",")}`;
}

/** THE PACKAGE STAMP (MESITA-6016): the five stored rates as one opaque
 *  string, made the way the price stamp is and for the same reason (a price,
 *  order or fee save from the same page must not make it stale).
 *  admin-voucher-prices-get answers it (`package_stamp`); a save that carries
 *  a rate sends it back (`expected_package_stamp`) and is refused with 409 when
 *  the stored rates are no longer those, so a tab opened before another
 *  admin's bonus change cannot undo it. Pure. */
export function packageStamp(r: Partial<Record<PackageField, unknown>>): string {
  return `p1:${PACKAGE_FIELDS.map((f) => r[f]).join(",")}`;
}

/** The three fee keys a save may carry (MESITA-5409). */
export const FEE_INPUT_FIELDS = ["voucher_fee_min_bps", "voucher_fee_max_bps", "voucher_fee_bps"] as const;

/** THE FEE STAMP (MESITA-6016): Mesita's stored fee range and fee today as one
 *  opaque string; `fee_stamp` in admin-voucher-prices-get, sent back by a fee
 *  save as `expected_fee_stamp` (409 when stale). Pure. */
export function feeStamp(f: { min_bps: number; max_bps: number; fee_bps: number }): string {
  return `f1:${f.min_bps},${f.max_bps},${f.fee_bps}`;
}

/** True when the save's body carries one of the five rates. */
export function hasPackageInput(body: Record<string, unknown>): boolean {
  return PACKAGE_FIELDS.some((f) => body[f] !== undefined);
}

/** True when the save's body carries a fee number (null keeps the saved one,
 *  as readFeeInput reads it). */
export function hasFeeInput(body: Record<string, unknown>): boolean {
  return FEE_INPUT_FIELDS.some((f) => body[f] !== undefined && body[f] !== null);
}

/** "10.00": centavos as a plain amount, for a rule's sentence. */
export const centsText = (cents: number) => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** THE LEAST A BASE MAY BE (MESITA-5634), per selling currency, in centavos:
 *  Stripe's minimum charge (MIN_CHARGE_CENTS, the one constant). Every
 *  multiplier is at least 1, so a base at the minimum keeps every voucher
 *  chargeable. admin-voucher-prices-get answers it in `price_limits`. */
export function voucherBaseFloorCents(): Record<string, number> {
  return Object.fromEntries(VOUCHER_CURRENCY_LIST.map((r) => [r.code.toLowerCase(), MIN_CHARGE_CENTS[r.code.toLowerCase()] ?? 0]));
}

/** The first base below Stripe's minimum charge for its currency, in a
 *  sentence Admin shows as is; null when none is. Run after
 *  voucherPriceRuleBroken, on the same whole configuration. Pure. */
export function voucherBaseFloorBroken(c: VoucherPriceConfig): string | null {
  for (const [cur, min] of Object.entries(voucherBaseFloorCents())) {
    if (c.voucher_base_cents[cur] < min) return `The ${cur.toUpperCase()} base price must be at least ${centsText(min)}, the least Stripe charges.`;
  }
  return null;
}

/** The five price keys a save may carry (MESITA-5586). */
export const VOUCHER_PRICE_INPUT_FIELDS = ["voucher_base_cents", ...Object.values(VOUCHER_PRICE_MULT_FIELDS)] as const;

/** True when the save's body carries a price. */
export function hasVoucherPriceInput(body: Record<string, unknown>): boolean {
  return VOUCHER_PRICE_INPUT_FIELDS.some((f) => body[f] !== undefined);
}

/** The save's prices (admin-cashback-defaults-save, MESITA-5586): a base per
 *  currency (`voucher_base_cents`, centavos by lower-case code; a currency
 *  left out keeps the saved base) and the four multipliers, each optional
 *  (absent keeps `saved`'s). None sent answers `write: null`: the save
 *  writes no price column. What was sent is merged over `saved` and the
 *  WHOLE configuration is checked (voucherPriceRuleBroken, then Stripe's
 *  minimum charge, voucherBaseFloorBroken), so one number can never push a
 *  price past Stripe's limit or under its minimum; `invalid_prices` names the
 *  rule. `write` holds ONLY the columns that were sent (the base whole, it is
 *  one column), never the saved ones read back; the save writes them as an
 *  UPDATE conditional on the row it read (MESITA-5634), so what is stored is
 *  exactly `merged`, the configuration judged here. `merged` is also the row
 *  to insert when there is none yet. Pure. */
export function readVoucherPriceInput(
  body: Record<string, unknown>,
  saved: VoucherPriceConfig,
): { ok: true; write: Partial<VoucherPriceConfig> | null; merged: VoucherPriceConfig | null } | { ok: false; code: "invalid_prices"; error: string } {
  if (!hasVoucherPriceInput(body)) return { ok: true, write: null, merged: null };
  const bad = (error: string) => ({ ok: false as const, code: "invalid_prices" as const, error });
  const merged: VoucherPriceConfig = { ...saved, voucher_base_cents: { ...saved.voucher_base_cents } };
  const write: Partial<VoucherPriceConfig> = {};
  if (body.voucher_base_cents !== undefined) {
    const sent = body.voucher_base_cents;
    if (!sent || typeof sent !== "object" || Array.isArray(sent)) return bad("The base price must be an object of cents by currency.");
    const selling = VOUCHER_CURRENCY_LIST.map((r) => r.code.toLowerCase());
    for (const [code, v] of Object.entries(sent as Record<string, unknown>)) {
      const cur = code.toLowerCase();
      if (!selling.includes(cur)) return bad(`${code.toUpperCase()} does not sell vouchers.`);
      if (typeof v !== "number" || !Number.isFinite(v)) return bad(`The ${cur.toUpperCase()} base price must be a number of cents.`);
      merged.voucher_base_cents[cur] = v;
    }
    write.voucher_base_cents = merged.voucher_base_cents;
  }
  for (const f of Object.values(VOUCHER_PRICE_MULT_FIELDS)) {
    if (body[f] === undefined) continue;
    const v = body[f];
    if (typeof v !== "number" || !Number.isFinite(v)) return bad(`${f} must be a whole number.`);
    merged[f] = v;
    write[f] = v;
  }
  const broken = voucherPriceRuleBroken(merged) ?? voucherBaseFloorBroken(merged);
  if (broken) return bad(broken);
  return { ok: true, write, merged };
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

/** The save's `preview_order` (admin-cashback-defaults-save): absent
 *  keeps the saved order (a rates-only save); present must be the four keys
 *  once each. */
export function readPreviewOrderInput(
  body: Record<string, unknown>,
): { ok: true; order: PreviewOrderKey[] | null } | { ok: false; code: "invalid_preview_order"; error: string } {
  if (body.preview_order === undefined) return { ok: true, order: null };
  const order = previewOrderFrom(body.preview_order);
  if (!order) {
    return { ok: false, code: "invalid_preview_order", error: "The order must list Welcome, Medium, Small and Big once each." };
  }
  return { ok: true, order };
}

/** The package save's row (MESITA-5158): the rates, and the order only when
 *  one was sent, so a rates-only save never touches the saved order. */
export function packageUpsertRow(
  rates: Record<string, number>,
  order: PreviewOrderKey[] | null,
  by: string,
  now: string,
): Record<string, unknown> {
  return { id: true, ...rates, ...(order ? { preview_order: order } : {}), updated_at: now, updated_by: by };
}

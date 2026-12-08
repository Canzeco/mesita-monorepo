// THE PLATFORM PRICES (MESITA-6354, Pato, 2026-12-08: "one Pricing page in
// the Admin console where Pato sets every price on the platform by hand").
// Three prices live in the one row public.platform_prices, each a price per
// country with a default for every other country, in US dollars (the
// currency these three products have always charged in):
//   place_create_cents  — adding a new place to Mesita
//   premier_pro_cents   — a year of Premier Pro (tier 1, "2X" in old code)
//   premier_max_cents   — a year of Premier Max (tier 2, "5X")
// Admin › Pricing is the one writer (admin-pricing-save). Every door that
// SHOWS a price reads the row fresh; a failed read, a missing row, or a
// missing or bad number reads the seed below, one number at a time. Every
// door that CHARGES (add-a-place checkout, Premier refill/upgrade start)
// reads it strictly (MESITA-6375): a failed read or a missing row refuses
// with a retryable 503 and opens nothing, so nobody pays a stale seed. A
// stored purchase keeps its own amount.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MIN_CHARGE_CENTS } from "../wallet/money.ts";

/** The currency of the three platform prices. */
export const PLATFORM_PRICE_CURRENCY = "usd";

/** One price per country: `default` for every country not listed, then
 *  ISO 3166-1 alpha-2 codes in upper case. Hundredths of a US dollar. */
export type CountryPrices = { default: number } & Record<string, number>;

export type PlatformPriceKey = "place_create_cents" | "premier_pro_cents" | "premier_max_cents";
export const PLATFORM_PRICE_KEYS: readonly PlatformPriceKey[] = ["place_create_cents", "premier_pro_cents", "premier_max_cents"];
export type PlatformPrices = Record<PlatformPriceKey, CountryPrices>;

/** The seed and the fallback: the live prices on the day the page shipped
 *  (US$10 to add a place, MESITA-5326; US$99 and US$999 a year for Pro and
 *  Max, MESITA-5677). The migration seeds the row with the same numbers. */
export const PLATFORM_PRICE_SEED: PlatformPrices = {
  place_create_cents: { default: 10_00 },
  premier_pro_cents: { default: 99_00 },
  premier_max_cents: { default: 999_00 },
};

/** Stripe's floor in US dollars, and its ceiling for one charge. TWIN of the
 *  CHECK on public.platform_prices. */
export const PLATFORM_PRICE_MIN_CENTS = MIN_CHARGE_CENTS.usd;
export const PLATFORM_PRICE_MAX_CENTS = 99_999_999;

const COUNTRY = /^[A-Z]{2}$/;
const isPrice = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= PLATFORM_PRICE_MIN_CENTS && v <= PLATFORM_PRICE_MAX_CENTS;

/** Every country a price can be set for (MESITA-6375): the 249 ISO 3166-1
 *  alpha-2 codes, plus XK (Kosovo), which Google's addresses use. A fixed
 *  list, not Intl.DisplayNames: the runtime names "ZZ" ("Unknown Region"),
 *  "UK", "EU" and other codes no address carries. TWIN of web-admin's
 *  COUNTRY_CODES (pricing-rules.ts). */
export const COUNTRY_CODES: ReadonlySet<string> = new Set(
  ("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
    "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
    "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
    "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
    "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
    "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG " +
    "UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW").split(" "),
);

/** A two-letter code on that list. Pure. */
export function isKnownCountry(code: string): boolean {
  return COUNTRY_CODES.has(code);
}

/** The most entries one price map may hold (MESITA-6375): every country
 *  plus the default, so a pasted or buggy payload cannot grow the row. */
export const COUNTRY_PRICES_MAX_KEYS = COUNTRY_CODES.size + 1;

/** The 503 a charge door answers when the prices or the place's country
 *  cannot be read (MESITA-6375). Retryable; nothing was charged. */
export const PRICES_UNREADABLE = { ok: false, code: "prices_unavailable", error: "Prices could not be read. Try again in a moment." } as const;

/** One stored price map, read safely: a bad default reads the seed's, a bad
 *  country entry is dropped. Pure. */
export function countryPricesFrom(raw: unknown, seed: CountryPrices): CountryPrices {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const out: CountryPrices = { default: isPrice(src.default) ? src.default : seed.default };
  for (const [k, v] of Object.entries(src)) {
    if (k !== "default" && COUNTRY.test(k) && isPrice(v)) out[k] = v;
  }
  return out;
}

/** The whole row, read safely. Pure. */
export function platformPricesFrom(row: Partial<Record<PlatformPriceKey, unknown>> | null | undefined): PlatformPrices {
  return {
    place_create_cents: countryPricesFrom(row?.place_create_cents, PLATFORM_PRICE_SEED.place_create_cents),
    premier_pro_cents: countryPricesFrom(row?.premier_pro_cents, PLATFORM_PRICE_SEED.premier_pro_cents),
    premier_max_cents: countryPricesFrom(row?.premier_max_cents, PLATFORM_PRICE_SEED.premier_max_cents),
  };
}

/** The price in this country: its own, else the default. Pure. */
export function priceForCountry(prices: CountryPrices, country: string | null | undefined): number {
  const cc = (country ?? "").toUpperCase();
  return cc && COUNTRY.test(cc) && isPrice(prices[cc]) ? prices[cc] : prices.default;
}

/** Premier Pro (tier 1) and Max (tier 2) in this country. Pure. */
export function premierPackCentsFor(prices: PlatformPrices, country: string | null | undefined): Record<1 | 2, number> {
  return { 1: priceForCountry(prices.premier_pro_cents, country), 2: priceForCountry(prices.premier_max_cents, country) };
}

/** The stored row and its `updated_at`. A failed read THROWS when `strict`
 *  (the admin save judges against the stored row, never a fallback), and so
 *  does a missing row when `requireRow` too (a charge door, MESITA-6375);
 *  otherwise it logs and answers the seed, so a door that only shows a
 *  price never fails. */
export async function readPlatformPrices(
  admin: SupabaseClient,
  opts: { strict?: boolean; requireRow?: boolean } = {},
): Promise<{ prices: PlatformPrices; updatedAt: string | null; updatedBy: string | null }> {
  let data: unknown = null;
  let error: { message: string } | null = null;
  try {
    ({ data, error } = await admin
      .from("platform_prices")
      .select("place_create_cents, premier_pro_cents, premier_max_cents, updated_at, updated_by")
      .eq("id", true)
      .maybeSingle());
  } catch (err) {
    error = { message: err instanceof Error ? err.message : String(err) };
  }
  if (error) {
    if (opts.strict) throw new Error(`platform_prices: ${error.message}`);
    console.error("[platform-prices] read", JSON.stringify({ error: error.message }));
    return { prices: platformPricesFrom(null), updatedAt: null, updatedBy: null };
  }
  if (!data && opts.strict && opts.requireRow) throw new Error("platform_prices: no row");
  const d = (data ?? null) as (Partial<Record<PlatformPriceKey, unknown>> & { updated_at?: string; updated_by?: string | null }) | null;
  return { prices: platformPricesFrom(d), updatedAt: d?.updated_at ?? null, updatedBy: d?.updated_by ?? null };
}

/** The row as a charge door reads it: a failed read or a missing row
 *  THROWS (the door answers PRICES_UNREADABLE). */
export function readPlatformPricesForCharge(admin: SupabaseClient): Promise<{ prices: PlatformPrices }> {
  return readPlatformPrices(admin, { strict: true, requireRow: true });
}

/** A place's country (upper case), from its Google address, or null. A
 *  failed RPC logs and answers null, unless `strict` (a charge door,
 *  MESITA-6375), where it THROWS: never the default price on a lookup that
 *  failed. A place with no country in its address is null either way. */
export async function readPlaceCountry(admin: SupabaseClient, placeId: string, opts: { strict?: boolean } = {}): Promise<string | null> {
  let data: unknown = null;
  let error: { message: string } | null = null;
  try {
    ({ data, error } = await admin.rpc("place_country", { p_place_id: placeId }));
  } catch (err) {
    error = { message: err instanceof Error ? err.message : String(err) };
  }
  if (error) {
    if (opts.strict) throw new Error(`place_country: ${error.message}`);
    console.error("[platform-prices] place_country", JSON.stringify({ place_id: placeId, error: error.message }));
    return null;
  }
  return typeof data === "string" && data ? data.toUpperCase() : null;
}

/** Premier Pro and Max as this place pays them, for a door that shows them. */
export async function premierPackCents(admin: SupabaseClient, placeId: string): Promise<Record<1 | 2, number>> {
  const [{ prices }, country] = await Promise.all([readPlatformPrices(admin), readPlaceCountry(admin, placeId)]);
  return premierPackCentsFor(prices, country);
}

/** Premier Pro and Max as a charge door reads them, with the country they
 *  were priced in (logged with the charge). THROWS when the prices or the
 *  country cannot be read (MESITA-6375). */
export async function premierPackForCharge(admin: SupabaseClient, placeId: string): Promise<{ pack: Record<1 | 2, number>; country: string | null }> {
  const [{ prices }, country] = await Promise.all([readPlatformPricesForCharge(admin), readPlaceCountry(admin, placeId, { strict: true })]);
  return { pack: premierPackCentsFor(prices, country), country };
}

/** The rules a saved map must keep, or the first one broken in a sentence
 *  Admin shows as is. Pure; TWIN of the CHECK on public.platform_prices. */
export function countryPricesRuleBroken(label: string, raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return `${label} must be a list of prices.`;
  const src = raw as Record<string, unknown>;
  if (!("default" in src)) return `${label} needs a price for every other country.`;
  if (Object.keys(src).length > COUNTRY_PRICES_MAX_KEYS) return `${label} can list at most ${COUNTRY_PRICES_MAX_KEYS - 1} countries.`;
  for (const [k, v] of Object.entries(src)) {
    if (k !== "default" && !COUNTRY.test(k)) return `${label}: "${k}" is not a two-letter country code.`;
    if (k !== "default" && !isKnownCountry(k)) return `${label}: "${k}" is not a country.`;
    const where = k === "default" ? "every other country" : k;
    if (typeof v !== "number" || !Number.isInteger(v)) return `${label} for ${where} must be a whole number of cents.`;
    if (v < PLATFORM_PRICE_MIN_CENTS || v > PLATFORM_PRICE_MAX_CENTS) {
      return `${label} for ${where} must be between US$${(PLATFORM_PRICE_MIN_CENTS / 100).toFixed(2)} and US$${(PLATFORM_PRICE_MAX_CENTS / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}.`;
    }
  }
  return null;
}

/** Premier Pro must cost less than Premier Max in every country (MESITA-6375):
 *  premier_upgrade_quote refuses Max <= Pro, so an equal or reversed pair
 *  would break every Pro place's upgrade there. Judged over every country
 *  either map lists, and every other country; a country one map leaves out
 *  reads that map's default. Answers the first country broken in a sentence
 *  Admin shows as is, or null. Pure; TWIN of web-admin's premierOrderBroken. */
export function premierOrderBroken(pro: CountryPrices, max: CountryPrices): string | null {
  const countries = [...new Set([...Object.keys(pro), ...Object.keys(max)])].filter((k) => k !== "default").sort();
  for (const cc of ["default", ...countries]) {
    const p = cc === "default" ? pro.default : priceForCountry(pro, cc);
    const m = cc === "default" ? max.default : priceForCountry(max, cc);
    if (p >= m) {
      const where = cc === "default" ? "every other country" : cc;
      return `Premier Pro must cost less than Premier Max (${where}: Pro US$${(p / 100).toFixed(2)}, Max US$${(m / 100).toFixed(2)}).`;
    }
  }
  return null;
}

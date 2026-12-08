// THE PLATFORM PRICES (MESITA-6354, Pato, 2026-12-08: "one Pricing page in
// the Admin console where Pato sets every price on the platform by hand").
// Three prices live in the one row public.platform_prices, each a price per
// country with a default for every other country, in US dollars (the
// currency these three products have always charged in):
//   place_create_cents  — adding a new place to Mesita
//   premier_pro_cents   — a year of Premier Pro (tier 1, "2X" in old code)
//   premier_max_cents   — a year of Premier Max (tier 2, "5X")
// Admin › Pricing is the one writer (admin-pricing-save). Every door that
// charges reads the row fresh; a missing row, or a missing or bad number,
// reads the seed below, one number at a time. A stored purchase keeps its
// own amount.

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
 *  (the admin save judges against the stored row, never a fallback);
 *  otherwise it logs and answers the seed, so a charge door never fails on
 *  a missing row. */
export async function readPlatformPrices(
  admin: SupabaseClient,
  opts: { strict?: boolean } = {},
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
  const d = (data ?? null) as (Partial<Record<PlatformPriceKey, unknown>> & { updated_at?: string; updated_by?: string | null }) | null;
  return { prices: platformPricesFrom(d), updatedAt: d?.updated_at ?? null, updatedBy: d?.updated_by ?? null };
}

/** A place's country (upper case), from its Google address, or null. */
export async function readPlaceCountry(admin: SupabaseClient, placeId: string): Promise<string | null> {
  let data: unknown = null;
  let error: { message: string } | null = null;
  try {
    ({ data, error } = await admin.rpc("place_country", { p_place_id: placeId }));
  } catch (err) {
    error = { message: err instanceof Error ? err.message : String(err) };
  }
  if (error) {
    console.error("[platform-prices] place_country", JSON.stringify({ place_id: placeId, error: error.message }));
    return null;
  }
  return typeof data === "string" && data ? data.toUpperCase() : null;
}

/** Premier Pro and Max as this place pays them. */
export async function premierPackCents(admin: SupabaseClient, placeId: string): Promise<Record<1 | 2, number>> {
  const [{ prices }, country] = await Promise.all([readPlatformPrices(admin), readPlaceCountry(admin, placeId)]);
  return premierPackCentsFor(prices, country);
}

/** The rules a saved map must keep, or the first one broken in a sentence
 *  Admin shows as is. Pure; TWIN of the CHECK on public.platform_prices. */
export function countryPricesRuleBroken(label: string, raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return `${label} must be a list of prices.`;
  const src = raw as Record<string, unknown>;
  if (!("default" in src)) return `${label} needs a price for every other country.`;
  for (const [k, v] of Object.entries(src)) {
    if (k !== "default" && !COUNTRY.test(k)) return `${label}: "${k}" is not a two-letter country code.`;
    const where = k === "default" ? "every other country" : k;
    if (typeof v !== "number" || !Number.isInteger(v)) return `${label} for ${where} must be a whole number of cents.`;
    if (v < PLATFORM_PRICE_MIN_CENTS || v > PLATFORM_PRICE_MAX_CENTS) {
      return `${label} for ${where} must be between US$${(PLATFORM_PRICE_MIN_CENTS / 100).toFixed(2)} and US$${(PLATFORM_PRICE_MAX_CENTS / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}.`;
    }
  }
  return null;
}

/**
 * Numeric band for Google price_level. Same 1–4 bands the consumer chip
 * uses (MX$100–200 … MX$500–800). price_level + currency are already on
 * the place row — this only formats them.
 *
 * decision: Pato live 2026-08-25 — admin Profile Google price shows the
 * numbers too, not only $$$$ + Casual.
 */

import { word } from "@/i18n/word";
import { currencyPrefix, DEFAULT_CURRENCY } from "@mesita/place-profile/lib/money";

const LEVEL_RANGES: Record<1 | 2 | 3 | 4, [number, number]> = {
  1: [100, 200],
  2: [200, 300],
  3: [300, 500],
  4: [500, 800],
};

const PRICE_NAMES = ["budget", "casual", "upscale", "fineDining"] as const;
export const MAX_PRICE_LEVEL = PRICE_NAMES.length;

export function priceLevelName(
  level: number | null | undefined,
): string | null {
  if (level == null || level < 1) return null;
  const n = Math.min(MAX_PRICE_LEVEL, Math.round(level));
  return word(`profile.label.${PRICE_NAMES[n - 1]}`);
}

/** The band in the one money format (MESITA-5850, Genesis Rule 4):
 *  "MX$500–800 per person", "US$500–800 per person", "CA$500–800 per
 *  person". The prefix is the one moneyLabel writes, so a dollar place never
 *  reads a bare "$", and the old "MX" after the amount (MESITA-3491) is gone.
 *  A currency with no symbol of its own never stands in front as a bare
 *  code: its code follows the amounts, "500–800 XYZ per person". Null when
 *  price_level is missing. */
export function formatPlacePriceRange(
  priceLevel: number | null | undefined,
  currency: string | null | undefined,
): string | null {
  if (priceLevel == null || priceLevel < 1 || priceLevel > 4) return null;
  const level = Math.round(priceLevel) as 1 | 2 | 3 | 4;
  const [min, max] = LEVEL_RANGES[level];
  const code = (currency || DEFAULT_CURRENCY).toUpperCase();
  const prefix = currencyPrefix(code).trim();
  // "US$", "MX$", "CA$", "€": a symbol. "XYZ" back, or nothing: no symbol.
  const symbol = prefix !== "" && prefix !== code;
  return symbol ? `${prefix}${min}–${max} per person` : `${min}–${max} ${code} per person`;
}

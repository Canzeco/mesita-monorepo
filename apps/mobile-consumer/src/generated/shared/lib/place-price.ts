import { DEFAULT_CURRENCY, moneyLabel } from "./money";

/**
 * Place price labels — two surfaces, two formats.
 *
 * decision: Pato — swipe shows $$$$ (price_level symbols); place profile
 * shows the numeric amount range in the one money format (MESITA-5615,
 * Genesis Rule 4): "MX$500–800 per person", never "$500–800MX".
 */

const LEVEL_RANGES = {
  1: [100, 200],
  2: [200, 300],
  3: [300, 500],
  4: [500, 800],
} as const satisfies Record<1 | 2 | 3 | 4, readonly [number, number]>;

/** What moneyLabel writes before the digits in a currency: "MX$", "US$",
 *  "€". For a price range ("MX$200–300") and an amount still being typed
 *  (the phone's Send gift), so neither builds its own "$". It lives here and
 *  not in money.ts, whose bytes are also the server's copy. */
export function moneyPrefix(currency: string): string {
  return /^\D*/.exec(moneyLabel(0, currency))?.[0] ?? "";
}

function withPerPerson(label: string): string {
  if (/per person/i.test(label)) return label;
  return `${label} per person`;
}

function fallbackFromLevel(
  priceLevel: number | null | undefined,
  currency: string | null | undefined,
): string | null {
  if (priceLevel == null || priceLevel < 1 || priceLevel > 4) return null;
  const level = Math.round(priceLevel) as 1 | 2 | 3 | 4;
  const [min, max] = LEVEL_RANGES[level];
  return `${moneyPrefix(currency || DEFAULT_CURRENCY)}${min}–${max}`;
}

function clampPriceLevel(
  priceLevel: number | null | undefined,
): 1 | 2 | 3 | 4 | null {
  if (priceLevel == null || priceLevel < 1) return null;
  return Math.min(4, Math.max(1, Math.round(priceLevel))) as 1 | 2 | 3 | 4;
}

/** Swipe / deck: $-symbols from price_level (e.g. $$$$). */
export function formatPlacePriceLevelSymbols(
  priceLevel: number | null | undefined,
): string | null {
  const level = clampPriceLevel(priceLevel);
  if (level == null) return null;
  return "$".repeat(level);
}

/** A stored range in the one format: a bare "$" takes the currency's prefix
 *  and the old "MX" after the amount goes ("$200–300MX" → "MX$200–300"). A
 *  range that already names its currency ("MX$200", "US$20") is left alone. */
function withCurrency(raw: string, currency: string | null | undefined): string {
  if (!raw.startsWith("$")) return raw;
  const mx = /^\$\s*[\d.,]+(?:\s*[–-]\s*[\d.,]+)?\s*MX\b/.test(raw);
  const rest = raw.slice(1).trimStart();
  if (mx) return `${moneyPrefix("MXN")}${rest.replace(/\s*MX\b/, "")}`;
  return `${moneyPrefix(currency || DEFAULT_CURRENCY)}${rest}`;
}

/** Place profile: numeric range when available (e.g. MX$500–800 per person). */
export function formatPlacePriceChip(input: {
  priceRange?: string | null;
  priceLevel?: number | null;
  currency?: string | null;
}): string | null {
  const raw = input.priceRange?.trim() ?? "";
  if (raw && /\d/.test(raw)) return withPerPerson(withCurrency(raw, input.currency));

  const fromLevel = fallbackFromLevel(input.priceLevel, input.currency);
  if (fromLevel) return withPerPerson(fromLevel);

  return formatPlacePriceLevelSymbols(input.priceLevel);
}

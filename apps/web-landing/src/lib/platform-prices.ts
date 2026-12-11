// THE THREE PLATFORM PRICES THE LANDING SHOWS (MESITA-6470). TWIN of
// PLATFORM_PRICE_SEED in supabase/supabase/functions/_shared/pricing/
// platform-prices.ts, the seed Admin › Pricing starts from and the live
// `platform_prices` row read on 2026-12-09 (US$10, US$100, US$1,000). The
// landing is anonymous and no `consumer-*` read answers prices yet, so the
// numbers live here; change them with an Admin › Pricing save.
// `platform-prices.test.ts` fails when this file and the seed disagree.
//
// US dollars, placeholders until Pato answers the currency question
// (MESITA-6406): no converted local price is shown anywhere. Every amount a
// reader sees carries the currency ("US$100"), never a bare "$", which
// reads as pesos in Mexico.

export const PLATFORM_PRICE_CENTS = {
  /** Standard: adding a place Mesita does not list yet, one time. */
  place_create_cents: 10_00,
  /** Premier Pro, one year. */
  premier_pro_cents: 100_00,
  /** Premier Max, one year. */
  premier_max_cents: 1_000_00,
} as const;

export type PlatformPriceKey = keyof typeof PLATFORM_PRICE_CENTS;

/** "US$1,000" (en, es-MX) or "US$1.000" (pt-BR): whole dollars, grouped as
 *  the reader's language groups them. */
export function usd(key: PlatformPriceKey, locale = "en-US"): string {
  const dollars = PLATFORM_PRICE_CENTS[key] / 100;
  return `US$${dollars.toLocaleString(locale, { maximumFractionDigits: 2 })}`;
}

// MESITA'S FEE (MESITA-6614, MESITA-6459). TWINS of MESITA_FEE_BPS_VOUCHER
// (0%) and MESITA_FEE_BPS_BID (10%) in
// supabase/supabase/functions/_shared/wallet/money.ts (changing either is a
// PR there, never a knob). The Business page says each fee and what the place
// gets from these numbers; `platform-prices.test.ts` fails when the files
// disagree. Stripe's own fee is the place's, on top, and is not in them.
export const VOUCHER_FEE_BPS = 0;
export const BID_FEE_BPS = 1000;

/** "0%": Mesita's fee on each voucher sold. */
export function voucherFeePct(): string {
  return `${VOUCHER_FEE_BPS / 100}%`;
}

/** "100%": what the place gets of each voucher a guest buys, before
 *  Stripe's fee. */
export function voucherKeepPct(): string {
  return `${(10_000 - VOUCHER_FEE_BPS) / 100}%`;
}

/** "10%": Mesita's fee on each bid a place accepts. */
export function bidFeePct(): string {
  return `${BID_FEE_BPS / 100}%`;
}

/** "90%": what the place gets of each bid it accepts, before Stripe's fee. */
export function bidKeepPct(): string {
  return `${(10_000 - BID_FEE_BPS) / 100}%`;
}

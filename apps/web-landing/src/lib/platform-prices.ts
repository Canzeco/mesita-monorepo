// THE THREE PLATFORM PRICES THE LANDING SHOWS (MESITA-6470). TWIN of
// PLATFORM_PRICE_SEED in supabase/supabase/functions/_shared/pricing/
// platform-prices.ts, the seed Admin › Pricing starts from and the live
// `platform_prices` row (US$10 to create, one time, since MESITA-6759; US$120 a year for Premier since
// MESITA-6696; Max, US$1,000, is no longer sold or shown). The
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
  /** Premier, one year (the one plan, MESITA-6696; the key keeps its name). */
  premier_pro_cents: 120_00,
  /** Max, one year: kept as the server's twin; no page sells or shows it. */
  premier_max_cents: 1_000_00,
} as const;

export type PlatformPriceKey = keyof typeof PLATFORM_PRICE_CENTS;

/** "US$1,000" (en, es-MX) or "US$1.000" (pt-BR): whole dollars, grouped as
 *  the reader's language groups them. */
export function usd(key: PlatformPriceKey, locale = "en-US"): string {
  const dollars = PLATFORM_PRICE_CENTS[key] / 100;
  return `US$${dollars.toLocaleString(locale, { maximumFractionDigits: 2 })}`;
}

// MESITA'S FEE ON A VOUCHER AND ON A BID (MESITA-6614, MESITA-6645). TWINS of
// MESITA_FEE_BPS_VOUCHER (0%) and MESITA_FEE_BPS_BID (10%) in
// supabase/supabase/functions/_shared/wallet/money.ts (changing either is a
// PR there, never a knob). The Business page says the fees and what the place
// keeps from these numbers; `platform-prices.test.ts` fails when the two
// files disagree.
export const VOUCHER_FEE_BPS = 0;
export const BID_FEE_BPS = 1000;

/** "10%": Mesita's fee on each bid it brings. */
export function bidFeePct(): string {
  return `${BID_FEE_BPS / 100}%`;
}

/** "0%": Mesita's fee on each voucher sold. */
export function voucherFeePct(): string {
  return `${VOUCHER_FEE_BPS / 100}%`;
}

// THE FEE THE BUSINESS PAGE ANNOUNCES (MESITA-6719, Pato 2026-12-11: "why
// the fuck you mention 0% vouchers, is 5%"): the 5% of the money model of
// 2026-12-11. The server still charges VOUCHER_FEE_BPS until MESITA-6699
// moves MESITA_FEE_BPS_VOUCHER to 500; then the two are one number again.
export const ANNOUNCED_VOUCHER_FEE_BPS = 500;

/** "5%": the voucher fee the Business page announces. */
export function announcedVoucherFeePct(): string {
  return `${ANNOUNCED_VOUCHER_FEE_BPS / 100}%`;
}

/** "100%": what the place keeps of each voucher a guest buys, before
 *  Stripe's card fee. */
export function voucherKeepPct(): string {
  return `${(10_000 - VOUCHER_FEE_BPS) / 100}%`;
}

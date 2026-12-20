// THE THREE PLATFORM PRICES THE LANDING SHOWS (MESITA-6470). TWIN of
// PLATFORM_PRICE_SEED in supabase/supabase/functions/_shared/pricing/
// platform-prices.ts, the seed Admin › Pricing starts from and the live
// `platform_prices` row (US$20 to create, one time, MESITA-6951, and
// US$200 a year for Premier, MESITA-6902; Max is not sold or shown). The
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
  place_create_cents: 20_00,
  /** Premier, one year (the one plan, MESITA-6696; the key keeps its name). */
  premier_pro_cents: 200_00,
  /** Max, one year: kept as the server's twin; no page sells or shows it. */
  premier_max_cents: 1_000_00,
} as const;

export type PlatformPriceKey = keyof typeof PLATFORM_PRICE_CENTS;

/** "US$1,000" (en, es-MX): whole dollars, grouped as
 *  the reader's language groups them. */
export function usd(key: PlatformPriceKey, locale = "en-US"): string {
  const dollars = PLATFORM_PRICE_CENTS[key] / 100;
  return `US$${dollars.toLocaleString(locale, { maximumFractionDigits: 2 })}`;
}

/** "US$20" or "US$19.50": an amount the server priced, in cents; the cents
 *  show only when there are some. */
export function usdCents(cents: number): string {
  return `US$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
}

/** "US$16.67": a yearly price as its twelfth, to the cent, for "a month,
 *  charged yearly" (MESITA-6902: worked out from the price, never typed). */
export function usdMonthly(key: PlatformPriceKey, locale = "en-US"): string {
  const dollars = Math.round(PLATFORM_PRICE_CENTS[key] / 12) / 100;
  return `US$${dollars.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// WHAT A REFERRAL CODE TAKES OFF AND WHAT IT EARNS (MESITA-7113). TWINS of
// PARTNER_DISCOUNT_PERCENT and PARTNER_COMMISSION_PERCENT in
// supabase/supabase/functions/_shared/partners/code.ts: the place pays 20%
// less, and whoever shared the code gets 50% of what it paid. The Referrals
// page says the money from these; `platform-prices.test.ts` and
// `referral-link-card.test.ts` pin them.
export const REFERRAL_DISCOUNT_PERCENT = 20;
export const REFERRAL_EARN_PERCENT = 50;

/** 800 for adding a place, 8000 with Premier: what one purchase made with a
 *  code earns, in cents. Add with Premier costs Premier's price (the add is
 *  inside it), so it earns the same. */
export function referralEarnCents(key: PlatformPriceKey): number {
  const paid = (PLATFORM_PRICE_CENTS[key] * (100 - REFERRAL_DISCOUNT_PERCENT)) / 100;
  return Math.round((paid * REFERRAL_EARN_PERCENT) / 100);
}

// MESITA'S FEES (MESITA-7543): the For Investors page says them. TWINS of
// MESITA_FEE_BPS_VOUCHER, MESITA_FEE_BPS_BILL and MESITA_FEE_BPS_BID in
// supabase/supabase/functions/_shared/wallet/money.ts; `platform-prices.test.ts`
// fails when they disagree. Basis points: 500 is 5%.
export const MESITA_FEE_BPS = {
  voucher: 500,
  bill: 500,
  bid: 1000,
} as const;

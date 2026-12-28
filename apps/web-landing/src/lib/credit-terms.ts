// THE CREDIT NUMBERS MESITA BUSINESS STATES (MESITA-6627). TWINS of the
// server's own: the smallest and the largest voucher on sale (Small and Big;
// Medium, MX$500 +10%, sells too since MESITA-8092 and is not printed here)
// of VOUCHER_CATALOG and OFFER_PACKAGE
// (supabase/supabase/functions/_shared/wallet/money.ts), the bid sizes and
// their fixed bonus of _shared/wallet/bids.ts, and the countries a place's Stripe
// account can live in (CONNECT_COUNTRIES, _shared/business/payments.ts). The
// landing is anonymous and no `consumer-*` read answers them, so they live
// here; `credit-terms.test.ts` fails when a twin and its source disagree.
//
// Pesos: the page shows what a place in Mexico sells, always as "MX$1,000",
// never a bare "$".

type VoucherSize = "small" | "big";

/** What the guest pays and the bonus on top, per size. */
export const VOUCHERS: Record<
  VoucherSize,
  { price_cents: number; bonus_bps: number }
> = {
  small: { price_cents: 200_00, bonus_bps: 500 },
  big: { price_cents: 2_000_00, bonus_bps: 2000 },
};

/** The two amounts a guest can bid: the Small Bid and the Big Bid. */
export const BID_AMOUNTS_CENTS = [20000, 200000] as const;

/** A bid's bonus is fixed by its size, and the places have these minutes to
 *  accept it (MESITA-7662). */
export const BID_BONUS = {
  small_bonus_bps: 3000,
  big_bonus_bps: 4000,
  life_min: 10,
} as const;

/** The minutes a bid lives. */
export function bidMinutes(): number {
  return BID_BONUS.life_min;
}

/** Where a place's Stripe account can live. */
export const CONNECT_COUNTRIES = ["MX", "US", "CA"] as const;

/** "MX$1,000" (en, es-MX): whole pesos. */
export function mxn(cents: number, locale = "en-US"): string {
  return `MX$${Math.floor(cents / 100).toLocaleString(locale)}`;
}

/** "100%": basis points as a whole percent. */
export function pct(bps: number): string {
  return `${bps / 100}%`;
}

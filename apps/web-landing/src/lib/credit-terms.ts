// THE CREDIT NUMBERS MESITA BUSINESS STATES (MESITA-6627). TWINS of the
// server's own: the three vouchers on sale (Small, Medium and Big) of
// VOUCHER_CATALOG and OFFER_PACKAGE
// (supabase/supabase/functions/_shared/wallet/money.ts), and the countries a place's Stripe
// account can live in (CONNECT_COUNTRIES, _shared/business/payments.ts). The
// landing is anonymous and no `consumer-*` read answers them, so they live
// here; `credit-terms.test.ts` fails when a twin and its source disagree.
//
// Pesos: the page shows what a place in Mexico sells, always as "MX$1,000",
// never a bare "$".

type VoucherSize = "small" | "medium" | "big";

/** What the guest pays and the bonus on top, per size. */
export const VOUCHERS: Record<
  VoucherSize,
  { price_cents: number; bonus_bps: number }
> = {
  small: { price_cents: 200_00, bonus_bps: 500 },
  medium: { price_cents: 500_00, bonus_bps: 1000 },
  big: { price_cents: 2_000_00, bonus_bps: 2000 },
};

/** What a voucher gives to spend: its price and the bonus on top. */
export function creditOf(voucher: {
  price_cents: number;
  bonus_bps: number;
}): number {
  return (
    voucher.price_cents + (voucher.price_cents * voucher.bonus_bps) / 10_000
  );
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

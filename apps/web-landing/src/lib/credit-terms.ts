// THE CREDIT NUMBERS MESITA BUSINESS STATES (MESITA-6627). TWINS of the
// server's own: the two voucher sizes on sale (Small and Big, MESITA-6667;
// Medium is off sale) of VOUCHER_CATALOG and OFFER_PACKAGE
// (supabase/supabase/functions/_shared/wallet/money.ts), the bid amounts and
// bonus fall of _shared/wallet/bids.ts, and the countries a place's Stripe
// account can live in (CONNECT_COUNTRIES, _shared/business/payments.ts). The
// landing is anonymous and no `consumer-*` read answers them, so they live
// here; `credit-terms.test.ts` fails when a twin and its source disagree.
//
// Pesos: the page shows what a place in Mexico sells, always as "MX$1,000",
// never a bare "$".

import { VOUCHER_FEE_BPS } from "@/lib/platform-prices";

export type VoucherSize = "small" | "big";

/** What the guest pays and the bonus on top, per size. */
export const VOUCHERS: Record<
  VoucherSize,
  { price_cents: number; bonus_bps: number }
> = {
  small: { price_cents: 200_00, bonus_bps: 1000 },
  big: { price_cents: 2_000_00, bonus_bps: 2000 },
};

/** The amounts a guest can bid. */
export const BID_AMOUNTS_CENTS = [20000, 50000, 100000] as const;

/** A bid's bonus: where it starts, its floor, its fall each minute (1 point
 *  every 2 minutes), and the minutes it then stays at the floor (none): one
 *  hour in all, 20% as it ends (MESITA-6777, MESITA-6953). */
export const BID_BONUS = {
  start_bps: 5000,
  floor_bps: 2000,
  decay_bps_per_min: 50,
  hold_min: 0,
} as const;

/** The minutes the bonus falls: from its start to its floor. */
export function bidFallMinutes(): number {
  return (
    (BID_BONUS.start_bps - BID_BONUS.floor_bps) / BID_BONUS.decay_bps_per_min
  );
}

/** The minutes a bid lives: the fall, then the hold at the floor. */
export function bidMinutes(): number {
  return bidFallMinutes() + BID_BONUS.hold_min;
}

/** Where a place's Stripe account can live. */
export const CONNECT_COUNTRIES = ["MX", "US", "CA"] as const;
export type ConnectCountry = (typeof CONNECT_COUNTRIES)[number];

/** "MX$1,000" (en, es-MX) or "MX$1.000" (pt-BR): whole pesos. */
export function mxn(cents: number, locale = "en-US"): string {
  return `MX$${Math.floor(cents / 100).toLocaleString(locale)}`;
}

/** What the guest holds after buying: the price plus the bonus. */
export function voucherCreditCents(size: VoucherSize): number {
  const v = VOUCHERS[size];
  return v.price_cents + Math.floor((v.price_cents * v.bonus_bps) / 10_000);
}

/** What the place receives when the guest buys: the price less Mesita's fee. */
export function voucherPlaceCents(size: VoucherSize): number {
  const price = VOUCHERS[size].price_cents;
  return price - Math.floor((price * VOUCHER_FEE_BPS) / 10_000);
}

/** "100%": basis points as a whole percent. */
export function pct(bps: number): string {
  return `${bps / 100}%`;
}

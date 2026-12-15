// THE BID AMOUNTS BY CURRENCY (MESITA-6773, Bids 9). A bid is in its places'
// currency: Mexico keeps MX$200, MX$500 and MX$1,000; the USA has US$20, 50,
// 100, 200 and 500 (Pato, 2026-12-11). Bids are off in any other currency.
//
// ONE source, read by the server and the phone: this file is copied
// byte-identical to supabase/supabase/functions/_shared/wallet/bid-amounts.ts
// and apps/mobile/shared/src/generated/shared/lib/bid-amounts.ts by
// `deno task sync-shared`; never edit a copy. The SQL twin is
// wallet_bid_open's amount list and the wallet_bids CHECK (the newest
// *bid*currency* migration); _shared/wallet/bids.test.ts pins them equal.
// It imports nothing: Deno and the phone resolve no path alike.

/** The only amounts a guest may bid, in hundredths of the currency, per
 *  lower-case ISO code. */
export const BID_AMOUNTS_BY_CURRENCY = {
  mxn: [20000, 50000, 100000],
  usd: [2000, 5000, 10000, 20000, 50000],
} as const;

export type BidCurrency = keyof typeof BID_AMOUNTS_BY_CURRENCY;

/** The currency a bid is in when nothing names one: pesos, as every bid
 *  before MESITA-6773 (an older phone sends no currency). */
export const BID_DEFAULT_CURRENCY: BidCurrency = "mxn";

/** The currency as a bid knows it ("MXN" → "mxn"), or null when bids are
 *  off in it. Pure. */
export function bidCurrency(currency: unknown): BidCurrency | null {
  if (typeof currency !== "string") return null;
  const c = currency.trim().toLowerCase();
  return Object.hasOwn(BID_AMOUNTS_BY_CURRENCY, c) ? (c as BidCurrency) : null;
}

/** The amounts a guest may bid in `currency`, smallest first; none when
 *  bids are off in it. Pure. */
export function bidAmounts(currency: unknown): readonly number[] {
  const c = bidCurrency(currency);
  return c ? BID_AMOUNTS_BY_CURRENCY[c] : [];
}

/** Whether `cents` is a bid amount in `currency`. Pure. */
export function isBidAmountIn(cents: unknown, currency: unknown): boolean {
  return typeof cents === "number" && bidAmounts(currency).includes(cents);
}

/** Whether `cents` is a bid amount in any currency bids are on in. Pure. */
export function isAnyBidAmount(cents: unknown): boolean {
  return typeof cents === "number" && Object.values(BID_AMOUNTS_BY_CURRENCY).some((list) => (list as readonly number[]).includes(cents));
}

/** The one currency of a bid's places: every place must share it, and bids
 *  must be on in it. `mixed_currency` when they differ, `currency_off` when
 *  they share one bids are off in. Pure. */
export function bidCurrencyOf(currencies: readonly (string | null | undefined)[]):
  | { ok: true; currency: BidCurrency }
  | { ok: false; code: "mixed_currency" | "currency_off" | "no_places" } {
  const seen = new Set(currencies.map((c) => (c ?? "").trim().toLowerCase()));
  if (seen.size === 0) return { ok: false, code: "no_places" };
  if (seen.size > 1) return { ok: false, code: "mixed_currency" };
  const c = bidCurrency([...seen][0]);
  return c ? { ok: true, currency: c } : { ok: false, code: "currency_off" };
}

/** The bonus at `bps` in whole units of the currency, rounded down: whole
 *  pesos or whole dollars (both count in hundredths), as
 *  wallet_bid_accept_open writes it. MX$1,000 at 70.42% is MX$704; US$50 at
 *  41% is US$20 (not US$20.50). Pure. */
export function bidBonusCents(amountCents: number, bps: number): number {
  return Math.floor((amountCents * bps) / 10000 / 100) * 100;
}

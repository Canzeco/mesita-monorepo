// THE BID SIZES BY CURRENCY (MESITA-7662; Pato, 2026-12-22). A bid is one of
// two sizes, Small or Big, at the price of the Small and Big vouchers in its
// places' currency (money.ts VOUCHER_CURRENCY_LIST: Small is the base, Big
// 10 times it): MX$200 and MX$2,000 in Mexico, US$10 and US$100 in the USA.
// Bids are off in any other currency. The bonus of each size is a number of
// bid_config (small_bonus_bps, big_bonus_bps), never written here.
// Before MESITA-7662 a bid was MX$200, 500 or 1,000 (US$20 to 500) with a
// bonus that fell; BID_AMOUNTS_EVER keeps those so an old row still reads.
//
// ONE source, read by the server and the phone: this file is copied
// byte-identical to supabase/supabase/functions/_shared/wallet/bid-amounts.ts
// and apps/mobile/shared/src/generated/shared/lib/bid-amounts.ts by
// `deno task sync-shared`; never edit a copy. The SQL twin is
// wallet_bid_amounts and the wallet_bids CHECK (the newest *bid* migration
// that names them); _shared/wallet/bids.test.ts pins them equal.
// It imports nothing: Deno and the phone resolve no path alike.

/** The only amounts a guest may bid, in hundredths of the currency, per
 *  lower-case ISO code: the Small Bid first, then the Big Bid. */
export const BID_AMOUNTS_BY_CURRENCY = {
  mxn: [20000, 200000],
  usd: [1000, 10000],
} as const;

/** Every amount a bid row may hold: today's and the ones sold before
 *  MESITA-7662. The wallet_bids CHECK's twin. */
export const BID_AMOUNTS_EVER = {
  mxn: [20000, 50000, 100000, 200000],
  usd: [1000, 2000, 5000, 10000, 20000, 50000],
} as const;

/** A bid's size. */
export type BidSize = "small" | "big";

/** The size of a bid of `cents` in `currency`: the first amount is Small,
 *  the second Big; null for any other amount (a bid from before
 *  MESITA-7662). Pure. */
export function bidSizeOf(cents: unknown, currency: unknown): BidSize | null {
  const list = bidAmounts(currency);
  return cents === list[0] ? "small" : cents === list[1] ? "big" : null;
}

/** How many bids of `creditCents` (price plus bonus) a place's room still
 *  holds; 0 for no room or a bid that owes nothing. Pure. */
export function bidsLeft(roomCents: number, creditCents: number): number {
  if (!(creditCents > 0) || !(roomCents > 0)) return 0;
  return Math.floor(roomCents / creditCents);
}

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
 *  wallet_bid_accept_open writes it. MX$200 at 50% is MX$100; MX$2,000 at
 *  60% is MX$1,200. Pure. */
export function bidBonusCents(amountCents: number, bps: number): number {
  return Math.floor((amountCents * bps) / 10000 / 100) * 100;
}

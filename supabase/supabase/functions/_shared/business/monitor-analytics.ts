// Monitor analytics (MESITA-4677). Pure: synthesized from the raw rows on
// every load, never stored (Rules §2: analytics are computed, never stored).

export type VisitRow = {
  consumer_id: string | null;
  at: string;
  status: string;
  bill_cents: number | null;
  tip_cents: number | null;
  /** The part of the bill paid in Mesita credit (MESITA-6549). */
  credit_cents: number | null;
};

export type VoucherRow = {
  consumer_id: string | null;
  at: string;
  amount_cents: number | null;
  bonus_cents: number | null;
  refunded_cents: number | null;
  /** Mesita's recorded share of the price; 0 on a purchase stored before
   *  fees were recorded (MESITA-6549). */
  application_fee_cents: number | null;
};

export type VisitsAnalytics = {
  visits: number;
  open: number;
  guests: number;
  returning: number;
  visits7d: number;
  visits30d: number;
  billed_cents: number;
  tips_cents: number;
  average_bill_cents: number;
  /** Paid in credit: the credit part of every paid bill (MESITA-6549). */
  credit_cents: number;
};

export type VouchersAnalytics = {
  vouchers: number;
  guests: number;
  returning: number;
  vouchers7d: number;
  vouchers30d: number;
  paid_cents: number;
  /** What the place got of paid_cents: the price less Mesita's recorded
   *  share, the voucher ticket's own split (MESITA-6549). */
  place_cents: number;
  bonus_cents: number;
  refunded_cents: number;
};

const DAY_MS = 86_400_000;

/** Guests, and guests seen on two or more different days. */
function people(rows: Array<{ consumer_id: string | null; at: string }>): { guests: number; returning: number } {
  const days = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.consumer_id) continue;
    let d = days.get(r.consumer_id);
    if (!d) days.set(r.consumer_id, (d = new Set()));
    d.add(r.at.slice(0, 10));
  }
  let returning = 0;
  for (const d of days.values()) if (d.size > 1) returning++;
  return { guests: days.size, returning };
}

function recent(rows: Array<{ at: string }>, now: number, days: number): number {
  const since = now - days * DAY_MS;
  return rows.filter((r) => Date.parse(r.at) >= since).length;
}

export function synthesizeVisits(rows: VisitRow[], now: number): VisitsAnalytics {
  const paid = rows.filter((r) => r.status === "paid");
  const billed = paid.reduce((s, r) => s + (r.bill_cents ?? 0), 0);
  return {
    visits: paid.length,
    open: rows.length - paid.length,
    ...people(paid),
    visits7d: recent(paid, now, 7),
    visits30d: recent(paid, now, 30),
    billed_cents: billed,
    tips_cents: paid.reduce((s, r) => s + (r.tip_cents ?? 0), 0),
    average_bill_cents: paid.length ? Math.round(billed / paid.length) : 0,
    credit_cents: paid.reduce((s, r) => s + (r.credit_cents ?? 0), 0),
  };
}

/** One purchase's share for the place: the price less Mesita's recorded fee.
 *  A fee of 0 (stored before fees were recorded) or above the price keeps the
 *  whole price, as voucherBreakdown draws no split for it. */
function placeShare(r: VoucherRow): number {
  const paid = r.amount_cents ?? 0;
  const fee = r.application_fee_cents ?? 0;
  return fee > 0 && fee <= paid ? paid - fee : paid;
}

export function synthesizeVouchers(rows: VoucherRow[], now: number): VouchersAnalytics {
  return {
    vouchers: rows.length,
    ...people(rows),
    vouchers7d: recent(rows, now, 7),
    vouchers30d: recent(rows, now, 30),
    paid_cents: rows.reduce((s, r) => s + (r.amount_cents ?? 0), 0),
    place_cents: rows.reduce((s, r) => s + placeShare(r), 0),
    bonus_cents: rows.reduce((s, r) => s + (r.bonus_cents ?? 0), 0),
    refunded_cents: rows.reduce((s, r) => s + (r.refunded_cents ?? 0), 0),
  };
}

// ── A total per currency (MESITA-5868) ────────────────────────────────────
// Pato: "an analytics total reads in the currency its money is actually in".
// A total over amounts in more than one currency is one line per currency,
// never one number under a borrowed label.

/** One currency's total: ISO code upper case, amount in its minor unit. */
export type CurrencyTotal = { currency: string; cents: number };

/** The ISO code as the wire carries it: trimmed, upper case. */
export function currencyCode(c: unknown): string | null {
  return typeof c === "string" && c.trim() ? c.trim().toUpperCase() : null;
}

/** Pure: the amounts summed per currency, one line for every currency in
 *  `known` (zero when none of the amounts is in it), in that order, then any
 *  other currency the amounts carry in the order first seen. An amount with
 *  no currency is never added to another currency's total. */
export function totalsByCurrency(
  amounts: Array<{ currency: string | null; cents: number }>,
  known: string[] = [],
): CurrencyTotal[] {
  const sums = new Map<string, number>();
  for (const c of known) sums.set(c, 0);
  for (const a of amounts) {
    if (!a.currency) continue;
    sums.set(a.currency, (sums.get(a.currency) ?? 0) + a.cents);
  }
  return [...sums].map(([currency, cents]) => ({ currency, cents }));
}

/** Pure: every currency the lists name, in the order first seen. */
export function currenciesOf(...lists: Array<Array<{ currency: string | null }>>): string[] {
  const seen = new Set<string>();
  for (const xs of lists) for (const x of xs) if (x.currency) seen.add(x.currency);
  return [...seen];
}

// Gifts (MESITA-5368, Pato: "do the same grid for Customers, Gifts and
// Payouts"): every gift link at the place, from wallet_gifts.
export type GiftRow = {
  sender_id: string | null;
  recipient_id: string | null;
  at: string;
  status: string;
  amount_cents: number | null;
  /** wallet_gifts.currency (MESITA-5868). */
  currency: string | null;
};

export type GiftsAnalytics = {
  gifts: number;
  claimed: number;
  waiting: number;
  taken_back: number;
  senders: number;
  friends: number;
  gifts30d: number;
  /** Claimed value and Waiting value, one line per currency the place's
   *  gifts are in (MESITA-5868); empty when the place has no gift. */
  claimed_value: CurrencyTotal[];
  waiting_value: CurrencyTotal[];
};

export function synthesizeGifts(rows: GiftRow[], now: number): GiftsAnalytics {
  const claimed = rows.filter((r) => r.status === "claimed");
  const waiting = rows.filter((r) => r.status === "open");
  const money = (xs: GiftRow[]) => xs.map((r) => ({ currency: currencyCode(r.currency), cents: r.amount_cents ?? 0 }));
  const known = currenciesOf(money(rows));
  const sum = (xs: GiftRow[]) => totalsByCurrency(money(xs), known);
  const distinct = (xs: Array<string | null>) => new Set(xs.filter((x): x is string => x !== null)).size;
  return {
    gifts: rows.length,
    claimed: claimed.length,
    waiting: waiting.length,
    taken_back: rows.filter((r) => r.status === "taken_back").length,
    senders: distinct(rows.map((r) => r.sender_id)),
    friends: distinct(claimed.map((r) => r.recipient_id)),
    gifts30d: recent(rows, now, 30),
    claimed_value: sum(claimed),
    waiting_value: sum(waiting),
  };
}

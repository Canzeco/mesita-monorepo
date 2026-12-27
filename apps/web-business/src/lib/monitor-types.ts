// Monitor's shapes (monitor.ts): the kinds, rows, cursors, pages and
// analytics the server sends, as it sends them.
import type { MonitorPeriod } from "@/lib/monitor-period";
import type { RowAccount } from "@/lib/row-account";

// No credit ledger kind (MESITA-6038): no route ever rendered one, and
// Credit (a card on Payments since MESITA-6275) is its own thing.
export const MONITOR_KINDS = ["visits", "vouchers", "gifts", "payments"] as const;
export type MonitorKind = (typeof MONITOR_KINDS)[number];

export type LinkKind = "visit" | "payment" | "voucher" | "credit";
export type MonitorLink = { kind: LinkKind; id: string };

export type MonitorRow = {
  id: string;
  at: string;
  rank: number;
  /** The guest's per-place key, or null for a deleted guest. */
  customer: string | null;
  other_customer: string | null;
  /** Masked by the server; null with no customer. */
  guest: string | null;
  other: string | null;
  /** The guest's photo and Instagram mark (MESITA-4554). */
  face?: { avatar_url: string | null; instagram: boolean } | null;
  other_face?: { avatar_url: string | null; instagram: boolean } | null;
  /** The currency of every amount on the row, upper case (MESITA-5850): the
   *  row's own, or the place's when it has none (a visit). The server says
   *  it; nothing here guesses one. */
  currency: string;
  payload: Record<string, unknown>;
  links: MonitorLink[];
  /** The Merchant account and the Stripe account it happened on (MESITA-7160). */
  account?: RowAccount | null;
};

export type MonitorCursor = { rank: number; at: string; id: string } | null;

/** Synthesized by the EF from the raw rows on every load (MESITA-4677). */
type VisitsAnalytics = {
  visits: number;
  open: number;
  guests: number;
  returning: number;
  visits7d: number;
  visits30d: number;
  billed_cents: number;
  tips_cents: number;
  average_bill_cents: number;
  /** Paid in credit (MESITA-6549); absent from a server older than it. */
  credit_cents?: number;
};
type VouchersAnalytics = {
  vouchers: number;
  guests: number;
  returning: number;
  vouchers7d: number;
  vouchers30d: number;
  paid_cents: number;
  /** What the place got of paid_cents (MESITA-6549); absent from a server
   *  older than it. */
  place_cents?: number;
  bonus_cents: number;
  refunded_cents: number;
};
/** One currency's total, as the server answers it (MESITA-5868). */
export type CurrencyTotal = { currency: string; cents: number };
/** Gifts (MESITA-5368), from every gift link at the place. */
type GiftsAnalytics = {
  gifts: number;
  claimed: number;
  waiting: number;
  taken_back: number;
  senders: number;
  friends: number;
  gifts30d: number;
  /** One line per currency the place's gifts are in (MESITA-5868). */
  claimed_value: CurrencyTotal[];
  waiting_value: CurrencyTotal[];
};
/** Customers (MESITA-5368), from every customer row. */
export type CustomersAnalytics = {
  customers: number;
  saved: number;
  visited: number;
  returning: number;
  bought: number;
  visits: number;
  spent_cents: number;
  average_spent_cents: number;
  owed_cents: number;
};
/** Payouts (MESITA-5368), the balance and every payout, live from Stripe.
 *  Each amount is one line per currency the Stripe account holds or pays out
 *  in, Stripe's own, never the place's (MESITA-5868). */
export type PayoutsAnalytics = {
  available: CurrencyTotal[];
  pending: CurrencyTotal[];
  in_transit: CurrencyTotal[];
  paid: CurrencyTotal[];
  payouts: number;
  /** Every payout Stripe lists, any status (MESITA-6549): the table's count;
   *  absent from a server older than it. `payouts` is the paid ones only. */
  listed?: number;
  paid7d: CurrencyTotal[];
  paid30d: CurrencyTotal[];
  failed: number;
};
export type MonitorAnalytics =
  | ({ kind: "visits" } & VisitsAnalytics)
  | ({ kind: "vouchers" } & VouchersAnalytics)
  | ({ kind: "gifts" } & GiftsAnalytics);

export type MonitorPage = {
  test_mode: boolean;
  kind: MonitorKind;
  timezone: string;
  /** The place's currency, upper case, for the page's totals (MESITA-5850). */
  currency: string;
  rows: MonitorRow[];
  next: MonitorCursor;
  /** How many Merchant accounts the place has had (MESITA-7160). */
  accounts?: number;
  /** Visits (MESITA-8065): true when every row's payload carries `reward`,
   *  its card part or null, and a stamp with no bill is a row of its own. */
  rewards?: boolean;
  /** Visits, Vouchers and Gifts, first unfiltered page only. */
  analytics?: VisitsAnalytics | VouchersAnalytics | GiftsAnalytics;
  /** Vouchers only (MESITA-5649): the line drawn where a refund would be,
   *  from Mesita's configuration. Nobody refunds a voucher purchase (MESITA-7114). */
  refund_note?: { en: string; es: string } | null;
  /** Vouchers only (MESITA-5876): the ticket's invoice line, the guest's own
   *  wording from Admin › Offers › Checkout copy. */
  invoice_note?: { en: string; es: string } | null;
};

/** `period` (MESITA-6728): the server cuts rows and numbers to it. */
export type MonitorFilter = { id?: string | null; customer?: string | null; period?: MonitorPeriod | null };

export type CustomerRow = {
  customer: string;
  owed_cents: number;
  last_seen: string;
  guest: string;
  face?: { avatar_url: string | null; instagram: boolean } | null;
  /** MESITA-4682: the Customers table's columns, computed by the server. */
  saved: boolean;
  visits: number;
  /** Paid bills and tips, less what was refunded. */
  spent_cents: number;
  vouchers: number;
  /** The place's currency, upper case: what Spent and Credit are in. */
  currency: string;
};
export type CustomerCursor = { owed: number; last_seen: string; key: string } | null;
export type CustomersPage = {
  test_mode: boolean;
  timezone: string;
  /** The place's currency, upper case (MESITA-5850). */
  currency: string;
  count: number;
  owed_cents: number;
  rows: CustomerRow[];
  next: CustomerCursor;
  /** First unfiltered page only (MESITA-5368). */
  analytics?: CustomersAnalytics;
};

export type Payout = {
  id: string;
  amount_cents: number;
  currency: string;
  status: string;
  arrival_date: string | null;
  created: string | null;
  bank: string | null;
  failure_message: string | null;
  account?: RowAccount | null;
};
export type PayoutsAnswer =
  | {
      state: "ok";
      payouts: Payout[];
      next: string | null;
      accounts?: number;
      /** Stripe did not answer for one of the place's accounts (MESITA-7160). */
      incomplete?: boolean;
      analytics?: PayoutsAnalytics;
    }
  | { state: "no_account" }
  | { state: "stripe_error" };

/** What Mesita paid the place ahead for a Mesita Capital purchase (MESITA-7762), by bank
 *  and outside Stripe: business-place-advances-list. */
export type PlaceAdvance = {
  id: string;
  /** When Mesita recorded it, never the bank's own date. */
  recorded_at: string;
  /** Null when it was paid to another owner than the place's owner now
   *  (MESITA-7767); then the two below are null too, so the amount can't be
   *  worked out from them. */
  paid_cents: number | null;
  /** The credit the place sells out of it, and how much is sold. */
  face_cents: number | null;
  sold_cents: number | null;
  currency: string;
  status: "selling" | "sold_out" | "paused" | "closed";
};

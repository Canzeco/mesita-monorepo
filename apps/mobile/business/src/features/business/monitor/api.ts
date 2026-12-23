import type { MonitorPeriod } from "./period";
import { z } from "zod";

import { callBusiness, EdgeError } from "@/lib/edge";

import type { MonitorKind, MonitorLink, MonitorRow } from "./model";
import { accountCount, rowAccount } from "./row-account";

// Monitor's reads (web-business lib/api/monitor.ts). A list that does not
// name its currency is refused, as on the web: no screen guesses one.

const face = z.object({ avatar_url: z.string().nullish().catch(null).transform((v) => v ?? null), instagram: z.boolean().catch(false) }).nullish().catch(null);
const named = z.string().min(1);

const customerRow = z.object({
  customer: z.string(),
  owed_cents: z.number().catch(0),
  last_seen: z.string().catch(""),
  guest: z.string().catch("Guest"),
  face,
  saved: z.boolean().catch(false),
  visits: z.number().catch(0),
  spent_cents: z.number().catch(0),
  vouchers: z.number().catch(0),
  currency: named,
});
export type CustomerRow = z.infer<typeof customerRow>;

const customerCursor = z.object({ owed: z.number(), last_seen: z.string(), key: z.string() }).nullish().catch(null);
export type CustomerCursor = z.infer<typeof customerCursor>;

const customersAnalytics = z.object({
  customers: z.number(),
  saved: z.number(),
  visited: z.number(),
  returning: z.number(),
  bought: z.number(),
  visits: z.number(),
  spent_cents: z.number(),
  average_spent_cents: z.number(),
  owed_cents: z.number(),
});

const customersPage = z.object({
  test_mode: z.boolean().catch(false),
  timezone: z.string().catch("America/Mexico_City"),
  currency: named,
  count: z.number().catch(0),
  owed_cents: z.number().catch(0),
  rows: z.array(customerRow).catch([]),
  next: customerCursor,
  analytics: customersAnalytics.nullish().catch(null),
});
export type CustomersPage = z.infer<typeof customersPage>;

/** business-place-customers-list: guests with money rows here, what the place owes each. */
export async function listCustomers(
  placeId: string,
  customer: string | null,
  before?: CustomerCursor,
  noAnalytics = false,
  /** MESITA-6754: the guests seen in the period; what each is owed stays now. */
  period?: MonitorPeriod | null,
): Promise<CustomersPage> {
  try {
    return await callBusiness(
      "business-place-customers-list",
      {
        place_id: placeId,
        ...(customer ? { customer } : {}),
        ...(before ? { before } : {}),
        ...(noAnalytics ? { no_analytics: true } : {}),
        ...(period ? { period } : {}),
      },
      customersPage,
    );
  } catch (e) {
    if (e instanceof EdgeError && e.code === "unreadable_answer") throw new CurrencyMissing();
    throw e;
  }
}

/** business-guest-report: one guest reported to Mesita (MESITA-7148), by the
 *  key Customers shows. */
export async function reportGuest(placeId: string, customer: string, note: string): Promise<void> {
  await callBusiness("business-guest-report", { place_id: placeId, customer, note }, z.object({}));
}

/** The answer named no currency (a server from before the currency rule). */
export class CurrencyMissing extends Error {
  constructor() {
    super("currency_missing");
  }
}

const LINK_KINDS = ["visit", "payment", "voucher", "credit"] as const;
const monitorLink = z.object({ kind: z.string(), id: z.string() });
const monitorRow = z.object({
  id: z.string(),
  at: z.string(),
  rank: z.number().catch(0),
  customer: z.string().nullish().catch(null).transform((v) => v ?? null),
  other_customer: z.string().nullish().catch(null).transform((v) => v ?? null),
  guest: z.string().nullish().catch(null).transform((v) => v ?? null),
  other: z.string().nullish().catch(null).transform((v) => v ?? null),
  face,
  other_face: face,
  currency: named,
  payload: z.record(z.string(), z.unknown()).catch({}),
  links: z
    .array(monitorLink)
    .catch([])
    .transform((ls) => ls.filter((l): l is MonitorLink => (LINK_KINDS as readonly string[]).includes(l.kind))),
  account: rowAccount,
});

const monitorCursor = z.object({ rank: z.number(), at: z.string(), id: z.string() }).nullish().catch(null);
export type MonitorCursor = z.infer<typeof monitorCursor>;

/** A configured line in both languages (Vouchers only). */
const lineNote = z.object({ en: z.string(), es: z.string() }).nullish().catch(null);

const monitorPage = z.object({
  test_mode: z.boolean().catch(false),
  timezone: z.string().catch("America/Mexico_City"),
  currency: named,
  rows: z.array(monitorRow).catch([]),
  next: monitorCursor,
  accounts: accountCount,
  /** Visits (MESITA-7750): the rows carry their reward part. */
  rewards: z.boolean().catch(false),
  analytics: z.record(z.string(), z.unknown()).nullish().catch(null),
  refund_note: lineNote,
  invoice_note: lineNote,
});
export type MonitorPageData = z.infer<typeof monitorPage> & { rows: MonitorRow[] };

/** The Visits page's nine figures (web MonitorAnalytics, kind visits). */
export const visitsAnalytics = z.object({
  visits: z.number(),
  open: z.number(),
  guests: z.number(),
  returning: z.number(),
  visits7d: z.number(),
  visits30d: z.number(),
  billed_cents: z.number(),
  average_bill_cents: z.number(),
  tips_cents: z.number(),
  /** Paid in credit (MESITA-6549); absent from a server older than it. */
  credit_cents: z.number().optional(),
});

/** `period` (MESITA-6754): the server cuts rows and numbers to it. */
export type MonitorFilter = {
  id: string | null;
  customer: string | null;
  period?: MonitorPeriod | null;
  /** Visits only (MESITA-7750): how the page shows a visit's reward part;
   *  absent, the list is bills alone, as before Rewards. */
  rewards?: VisitRewards;
  /** Visits only: the visits with that part. */
  part?: VisitPart | null;
};

/** `both`: every visit, its reward and its bill. `only`: reward visits, with
 *  no bill and no money (Payments off, or not activated here yet). */
export type VisitRewards = "both" | "only";
export type VisitPart = "reward" | "bill";

/** A visit as a page with no bills reads it (MESITA-7750): its reward alone.
 *  A day with both parts comes as its bill's row, so the money, the payments
 *  and the account are dropped here, before the row, its sheet or the CSV. */
function rewardAlone(row: MonitorRow): MonitorRow {
  return { ...row, payload: { status: "reward", ticket_status: null, reward: row.payload.reward }, links: [], account: null };
}

/** business-place-monitor-list: one kind's rows, newest first, 50 a page.
 *  `noAnalytics`: the Export's reads, which have no use for the figures. */
export async function listMonitor(placeId: string, kind: MonitorKind, filter: MonitorFilter, before?: MonitorCursor, noAnalytics = false): Promise<MonitorPageData> {
  try {
    const page = await callBusiness(
      "business-place-monitor-list",
      {
        place_id: placeId,
        kind,
        ...(filter.customer ? { customer: filter.customer } : {}),
        ...(filter.id ? { id: filter.id } : {}),
        ...(filter.period ? { period: filter.period } : {}),
        ...(before ? { before } : {}),
        ...(noAnalytics ? { no_analytics: true } : {}),
        // MESITA-7750: a visit's reward part; reward visits alone where the
        // page shows no bills.
        ...(filter.rewards ? { rewards: true } : {}),
        ...(filter.rewards === "only" ? { part: "reward" } : filter.rewards && filter.part ? { part: filter.part } : {}),
        // MESITA-7726: this app knows Special vouchers; the server names each
        // voucher row's kind only while the Special gate is on.
        special: true,
      },
      monitorPage,
    );
    // Rewards went off since the page asked: what came back is bills, which a
    // page with no money must not show.
    if (filter.rewards !== "only") return page;
    if (!page.rewards) throw new CurrencyMissing();
    return { ...page, rows: page.rows.map(rewardAlone), analytics: undefined, accounts: undefined };
  } catch (e) {
    if (e instanceof EdgeError && e.code === "unreadable_answer") throw new CurrencyMissing();
    throw e;
  }
}

/** The Vouchers page's eight figures (web MonitorAnalytics, kind vouchers). */
export const vouchersAnalytics = z.object({
  vouchers: z.number(),
  guests: z.number(),
  returning: z.number(),
  vouchers7d: z.number(),
  vouchers30d: z.number(),
  paid_cents: z.number(),
  /** What the place got of paid_cents (MESITA-6549); absent from an older server. */
  place_cents: z.number().optional(),
  bonus_cents: z.number(),
  refunded_cents: z.number(),
});

const currencyTotal = z.object({ currency: z.string(), cents: z.number() });
/** The Gifts page's nine figures; the values one line per currency. */
export const giftsAnalytics = z.object({
  gifts: z.number(),
  claimed: z.number(),
  waiting: z.number(),
  taken_back: z.number(),
  senders: z.number(),
  friends: z.number(),
  gifts30d: z.number(),
  claimed_value: z.array(currencyTotal).catch([]),
  waiting_value: z.array(currencyTotal).catch([]),
});

const OFFERED_VOUCHER_KEYS = ["voucher_200", "voucher_5000"] as const;
const placePayments = z.object({
  test_mode: z.boolean().catch(false),
  account: z
    .object({ state: z.string().catch("none"), charges_enabled: z.boolean().catch(false), livemode: z.boolean().catch(false) })
    .catch({ state: "none", charges_enabled: false, livemode: false }),
  settings: z.record(z.string(), z.unknown()).catch({}),
  vouchers_on_sale: z.boolean().nullish().catch(null),
});

export type PaymentsState = { hasAccount: boolean; takesCards: boolean; vouchersLive: boolean };

/** What Monitor needs from business-payments-get (web offers-state): an
 *  account at all, one that takes cards in the server's mode, and whether
 *  guests can buy a voucher now (the server's Prepay flag, else Accept
 *  Prepayments on with one voucher on). */
export async function paymentsState(placeId: string): Promise<PaymentsState> {
  const p = await callBusiness("business-payments-get", { place_id: placeId }, placePayments);
  const s = p.settings;
  const takesCards = p.account.charges_enabled && p.account.livemode === !p.test_mode;
  const vouchersLive =
    typeof p.vouchers_on_sale === "boolean"
      ? p.vouchers_on_sale
      : Boolean(s.prepayments && s.stripe_payments && takesCards) && OFFERED_VOUCHER_KEYS.some((k) => Boolean(s[k]));
  return { hasAccount: p.account.state !== "none", takesCards, vouchersLive };
}

const viewsAnalytics = z.object({
  views: z.number().catch(0),
  anonymous: z.number().catch(0),
  viewers: z.number().catch(0),
  returning: z.number().catch(0),
  views7d: z.number().catch(0),
  views30d: z.number().catch(0),
  viewers30d: z.number().catch(0),
});
const placeViews = z.object({
  /** The card on a screen (the page's Views); `views` is a profile open (its
   *  Opens). Null from an older server (MESITA-7470). */
  impressions: z.number().nullish().catch(null).transform((v) => v ?? null),
  views: z.number().catch(0),
  likes: z.number().catch(0),
  shares: z.number().catch(0),
  timezone: z.string().catch("America/Mexico_City"),
  analytics: viewsAnalytics.nullish().catch(null),
  /** Where the card was seen (MESITA-7542): Views' own analytics. Null from an older server. */
  sources: z
    .object({ home: z.number().catch(0), search: z.number().catch(0), memo: z.number().catch(0), social: z.number().catch(0) })
    .nullish()
    .catch(null)
    .transform((v) => v ?? null),
});
export type PlaceViews = z.infer<typeof placeViews>;

/** business-place-views-get: the Views summary. */
export async function getPlaceViews(placeId: string, period?: MonitorPeriod | null): Promise<PlaceViews> {
  return callBusiness("business-place-views-get", { place_id: placeId, ...(period ? { period } : {}) }, placeViews);
}

const viewEvent = z.object({
  kind: z.enum(["viewed", "saved", "shared"]).catch("viewed"),
  at: z.string(),
  customer: z.string().nullish().catch(null).transform((v) => v ?? null),
  person: z.object({
    name: z.string().catch("Guest"),
    avatarUrl: z.string().nullish().catch(null).transform((v) => v ?? null),
    handle: z.string().nullish().catch(null).transform((v) => v ?? null),
    followers: z.number().catch(0),
    instagram: z.boolean().catch(false),
  }),
});
export type ViewEvent = z.infer<typeof viewEvent>;
const viewsLog = z.object({ events: z.array(viewEvent).catch([]), next: z.string().nullish().catch(null) });
export type ViewsLog = z.infer<typeof viewsLog>;

/** The two pages over the log (MESITA-7262): Views is opens and shares. */
export type ViewsList = "views" | "likes";

/** business-place-views-log-list: who viewed and shared, or who liked, 30 a page. */
export async function listViewsLog(placeId: string, list: ViewsList, customer: string | null, before?: string | null, period?: MonitorPeriod | null): Promise<ViewsLog> {
  return callBusiness(
    "business-place-views-log-list",
    { place_id: placeId, list, ...(before ? { before } : {}), ...(customer ? { customer } : {}), ...(period ? { period } : {}) },
    viewsLog,
  );
}

const payout = z.object({
  id: z.string(),
  amount_cents: z.number().catch(0),
  currency: z.string(),
  status: z.string().catch("pending"),
  arrival_date: z.string().nullish().catch(null).transform((v) => v ?? null),
  created: z.string().nullish().catch(null).transform((v) => v ?? null),
  bank: z.string().nullish().catch(null).transform((v) => v ?? null),
  failure_message: z.string().nullish().catch(null).transform((v) => v ?? null),
  account: rowAccount,
});
export type Payout = z.infer<typeof payout>;
const totals = z.array(currencyTotal).catch([]);
const payoutsAnalytics = z.object({
  available: totals,
  pending: totals,
  in_transit: totals,
  paid: totals,
  payouts: z.number().catch(0),
  paid7d: totals,
  paid30d: totals,
  failed: z.number().catch(0),
  /** Every payout Stripe lists, any status: the table's count (MESITA-6549). */
  listed: z.number().nullish().catch(null),
});
const payoutsAnswer = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("ok"),
    payouts: z.array(payout).catch([]),
    next: z.string().nullish().catch(null),
    analytics: payoutsAnalytics.nullish().catch(null),
    accounts: accountCount,
    /** Stripe did not answer for one of the place's accounts (MESITA-7160). */
    incomplete: z.boolean().optional().catch(undefined),
  }),
  z.object({ state: z.literal("no_account") }),
  z.object({ state: z.literal("stripe_error") }),
]);
export type PayoutsAnswer = z.infer<typeof payoutsAnswer>;

/** business-place-payouts-get: payouts to the place's bank, live from Stripe, 10 a page. */
export async function getPayouts(placeId: string, before?: string | null, period?: MonitorPeriod | null): Promise<PayoutsAnswer> {
  return callBusiness("business-place-payouts-get", { place_id: placeId, ...(before ? { before } : {}), ...(period ? { period } : {}) }, payoutsAnswer);
}

/** business-payment-dashboard-open: a one-time Stripe Express dashboard link. */
export async function openPaymentDashboard(placeId: string): Promise<string> {
  const r = await callBusiness("business-payment-dashboard-open", { place_id: placeId }, z.object({ url: z.string().url() }));
  return r.url;
}

const bookingCursor = z.object({ created_at: z.string(), id: z.string() }).nullish().catch(null);
export type BookingCursor = z.infer<typeof bookingCursor>;
const bookingRow = z.object({
  id: z.string(),
  reserved_at: z.string(),
  party_size: z.number().catch(0),
  /** The ticket catalog's key; null for a stored state it does not hold. */
  ticket_status: z.string().nullish().catch(null).transform((v) => v ?? null),
  /** The name the table is under. */
  name: z.string().nullish().catch(null).transform((v) => v ?? null),
  notes: z.string().nullish().catch(null).transform((v) => v ?? null),
  reference_code: z.string().nullish().catch(null).transform((v) => v ?? null),
  created_at: z.string(),
});
export type BookingRow = z.infer<typeof bookingRow>;
const bookingsPage = z.object({
  rows: z.array(bookingRow).catch([]),
  next: bookingCursor,
  total: z.number().nullish().catch(null).transform((v) => v ?? null),
  timezone: z.string().catch("America/Mexico_City"),
});
export type BookingsPage = z.infer<typeof bookingsPage>;

/** business-place-reservations-list (web lib/api/bookings.ts, MESITA-7413):
 *  the tables guests booked here through Mesita, newest ask first, 50 a page. */
export async function listBookings(placeId: string, before?: BookingCursor, period?: MonitorPeriod | null): Promise<BookingsPage> {
  return callBusiness("business-place-reservations-list", { place_id: placeId, ...(period ? { period } : {}), ...(before ? { before } : {}) }, bookingsPage);
}

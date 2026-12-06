// admin-voucher-sales-get' pure half (MESITA-5138): how many Welcome,
// Small, Medium and Big vouchers sold, and for how much, per place and in
// total, by week — the numbers the team reads to learn whether the fixed
// voucher rates (Rules the package: Welcome +50%, Small +10%, Medium +15%,
// Big +50%, MESITA-5134) are the right ones. Plus every voucher purchase a
// Stripe dispute has ever touched, so a chargeback — Big first, MX$10,000 at
// +50% bonus — is an alert Pato sees here, not a line in a log only
// connect-events.ts ever reads.
//
// Counts and money are gross, as sold: a later refund or a lost dispute
// does not shrink a week's numbers (disputes already have their own alert
// list below). Tested by voucher-sales.test.ts.
//
// Each disputed purchase carries `ticket_status`, its one status from the
// ticket catalog (MESITA-5582): the page prints the catalog's word and
// colour for it, never a word of its own.

import { type TicketStatusKey, voucherTicketStatus } from "../tickets/catalog.ts";

/** The four sizes the Offers page sells (MESITA-5134); any other key is
 *  never counted here. */
export const VOUCHER_SIZE_OF: Record<string, "welcome" | "small" | "medium" | "big"> = {
  voucher_welcome: "welcome",
  voucher_200: "small",
  voucher_1000: "medium",
  voucher_5000: "big",
};
export const VOUCHER_SIZES = ["welcome", "small", "medium", "big"] as const;
export type VoucherSize = (typeof VOUCHER_SIZES)[number];

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
/** How many weeks the dashboard shows, the current one included (enough to
 *  see a rate's early weeks move before the team changes it). */
export const WINDOW_WEEKS = 12;

export type SoldVoucher = {
  id: string;
  place_id: string;
  voucher: string | null;
  amount_cents: number;
  bonus_cents: number;
  currency: string;
  paid_at: string | null;
};

export type SizeTotal = { count: number; amount_cents: number; bonus_cents: number };

function emptyTotals(): Record<VoucherSize, SizeTotal> {
  return {
    welcome: { count: 0, amount_cents: 0, bonus_cents: 0 },
    small: { count: 0, amount_cents: 0, bonus_cents: 0 },
    medium: { count: 0, amount_cents: 0, bonus_cents: 0 },
    big: { count: 0, amount_cents: 0, bonus_cents: 0 },
  };
}

function add(t: SizeTotal, v: SoldVoucher): void {
  t.count += 1;
  t.amount_cents += v.amount_cents;
  t.bonus_cents += v.bonus_cents;
}

/** Weeks are Mexico City weeks: the team reads Monday to Sunday as the
 *  restaurants live it, so a Sunday-night sale never reads as next week's. */
export const SALES_TIME_ZONE = "America/Mexico_City";

const partsFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: SALES_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Mexico City's wall clock at `ms`, as the same numbers read as UTC. */
function localAsUtcMs(ms: number): number {
  const p: Record<string, number> = {};
  for (const part of partsFormat.formatToParts(new Date(ms))) if (part.type !== "literal") p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** The instant a Mexico City wall-clock time (given as UTC numbers) happens. */
function instantOfLocal(localUtcMs: number): number {
  let guess = localUtcMs - (localAsUtcMs(localUtcMs) - localUtcMs);
  guess = localUtcMs - (localAsUtcMs(guess) - guess);
  return guess;
}

/** Monday 00:00 Mexico City of the week `ms` falls in, as UTC numbers of its
 *  wall clock (so the date part reads straight off). ISO's Monday-first week,
 *  not the US's Sunday-first. */
function mondayLocal(ms: number): number {
  const local = new Date(localAsUtcMs(ms));
  const day = local.getUTCDay(); // 0 Sun..6 Sat
  const backToMonday = day === 0 ? 6 : day - 1;
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - backToMonday);
}

/** Monday of the Mexico City week `iso` falls in, as `YYYY-MM-DD`. */
export function weekStartOf(iso: string): string {
  return new Date(mondayLocal(Date.parse(iso))).toISOString().slice(0, 10);
}

/** The instant the window opens: Monday 00:00 Mexico City of the current week,
 *  minus `windowWeeks - 1` weeks, so the oldest week shown is a whole one.
 *  The read and the fold both use it. */
export function windowStartMs(nowMs: number, windowWeeks: number = WINDOW_WEEKS): number {
  return instantOfLocal(mondayLocal(nowMs) - (windowWeeks - 1) * WEEK_MS);
}

export type PlaceWeekRow = { place_id: string; place_name: string; currency: string } & Record<VoucherSize, SizeTotal>;
export type VoucherSalesWeek = {
  week_start: string;
  currency: string;
  total: Record<VoucherSize, SizeTotal>;
  places: PlaceWeekRow[];
};

/** Grouped by week (newest first) and by currency within a week (places sell
 *  in one currency each, but two could in principle share a week); within a
 *  week, places sorted by total money (price + bonus) descending. Purchases
 *  before `windowStartMs`, unpaid ones (`paid_at` null) and a
 *  voucher this page doesn't sell (a retired key, or null) are dropped. Pure. */
export function voucherSalesByWeek(
  purchases: readonly SoldVoucher[],
  placeNameOf: (placeId: string) => string,
  nowMs: number,
  windowWeeks: number = WINDOW_WEEKS,
): VoucherSalesWeek[] {
  const since = windowStartMs(nowMs, windowWeeks);
  const byKey = new Map<string, VoucherSalesWeek>();
  for (const p of purchases) {
    const size = p.voucher ? VOUCHER_SIZE_OF[p.voucher] : undefined;
    if (!size || !p.paid_at) continue;
    const paidMs = Date.parse(p.paid_at);
    if (!Number.isFinite(paidMs) || paidMs < since) continue;
    const week_start = weekStartOf(p.paid_at);
    const currency = p.currency.toLowerCase();
    const weekKey = `${week_start}:${currency}`;
    let week = byKey.get(weekKey);
    if (!week) {
      week = { week_start, currency, total: emptyTotals(), places: [] };
      byKey.set(weekKey, week);
    }
    add(week.total[size], p);
    let place = week.places.find((r) => r.place_id === p.place_id);
    if (!place) {
      place = { place_id: p.place_id, place_name: placeNameOf(p.place_id), currency, welcome: { count: 0, amount_cents: 0, bonus_cents: 0 }, small: { count: 0, amount_cents: 0, bonus_cents: 0 }, medium: { count: 0, amount_cents: 0, bonus_cents: 0 }, big: { count: 0, amount_cents: 0, bonus_cents: 0 } };
      week.places.push(place);
    }
    add(place[size], p);
  }
  const moneyOf = (t: Record<VoucherSize, SizeTotal>) => VOUCHER_SIZES.reduce((sum, s) => sum + t[s].amount_cents + t[s].bonus_cents, 0);
  const weeks = [...byKey.values()];
  for (const w of weeks) w.places.sort((a, b) => moneyOf(b) - moneyOf(a) || a.place_name.localeCompare(b.place_name));
  weeks.sort((a, b) => (a.week_start < b.week_start ? 1 : a.week_start > b.week_start ? -1 : a.currency.localeCompare(b.currency)));
  return weeks;
}

export type DisputedVoucher = {
  id: string;
  place_id: string;
  place_name: string;
  voucher: string;
  size: VoucherSize;
  amount_cents: number;
  bonus_cents: number;
  currency: string;
  status: string;
  /** The purchase's status from the ticket catalog (_shared/tickets/catalog.ts):
   *  processing | paid_bonus_pending | completed | failed | disputed |
   *  refunded. Null only for a stored status the catalog does not know. */
  ticket_status: TicketStatusKey<"voucher"> | null;
  /** How much of `amount_cents` went back to the card, by a refund or a lost
   *  dispute; less than the amount on a part refund (MESITA-5643). */
  refunded_cents: number;
  dispute_status: string;
  disputed_at: string;
  paid_at: string | null;
};

export type DisputeInput = SoldVoucher & {
  status: string;
  dispute_status: string | null;
  disputed_at: string | null;
  refunded_cents?: number | null;
};

/** Every voucher purchase Stripe has ever disputed, newest first — the
 *  alert (MESITA-5138). `lost` and a Big voucher sort first within a tie on
 *  age, so the one the team most needs to see (money actually gone, or the
 *  MX$10,000 +50% size named in the issue) never scrolls off a short list.
 *  `bonusAvailableAtOf` answers when a purchase's bonus lands (its bonus
 *  entry's `available_at`; null with no bonus), which only the catalog's
 *  mapper reads: a paid purchase whose bonus is still ahead of `nowMs` is
 *  Paid, bonus pending. A lost dispute on a purchase still stored `paid`
 *  (the reversal is not written) reads Disputed, never Completed
 *  (MESITA-5643). Pure. */
export function voucherDisputes(
  purchases: readonly DisputeInput[],
  placeNameOf: (placeId: string) => string,
  nowMs: number,
  bonusAvailableAtOf: (purchaseId: string) => string | null = () => null,
): DisputedVoucher[] {
  const rows: DisputedVoucher[] = [];
  for (const p of purchases) {
    const size = p.voucher ? VOUCHER_SIZE_OF[p.voucher] : undefined;
    if (!size || !p.dispute_status || !p.disputed_at) continue;
    rows.push({
      id: p.id,
      place_id: p.place_id,
      place_name: placeNameOf(p.place_id),
      voucher: p.voucher as string,
      size,
      amount_cents: p.amount_cents,
      bonus_cents: p.bonus_cents,
      currency: p.currency.toLowerCase(),
      status: p.status,
      ticket_status: voucherTicketStatus({ ...p, bonus_available_at: bonusAvailableAtOf(p.id) }, nowMs),
      refunded_cents: p.refunded_cents ?? 0,
      dispute_status: p.dispute_status,
      disputed_at: p.disputed_at,
      paid_at: p.paid_at,
    });
  }
  rows.sort((a, b) => {
    const t = Date.parse(b.disputed_at) - Date.parse(a.disputed_at);
    if (t !== 0) return t;
    if ((a.dispute_status === "lost") !== (b.dispute_status === "lost")) return a.dispute_status === "lost" ? -1 : 1;
    if ((a.size === "big") !== (b.size === "big")) return a.size === "big" ? -1 : 1;
    return 0;
  });
  return rows;
}

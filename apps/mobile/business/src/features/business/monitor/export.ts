// Monitor's Export (MESITA-6360; the web's ExportButton + monitor-columns.ts
// of MESITA-4554, 4682, 6026, 6032): every Monitor list as one CSV file a
// spreadsheet opens, the same file the web downloads. It reads every page
// with the filter the screen shows, up to 5,000 rows, through the same
// owner-only Edge Functions, asking for no analytics. Every guest list starts
// Guest name · Customer no. (Payouts and Reservations have neither column);
// every date is ISO-8601 in the place's time with its
// offset; the words stay English; UTF-8 with a BOM, so accents survive; a
// cell a spreadsheet would run as a formula is quoted first.
//
// Framework-free: export-button.tsx hands the text to the share sheet.

import { currentPeriod } from "./period";
import { getPayouts, listBookings, listCustomers, listMonitor, listViewsLog, type BookingCursor, type CustomerCursor, type CustomerRow, type MonitorCursor, type MonitorFilter, type ViewsList } from "./api";
import { listRewardEvents, type RewardEventRow } from "../rewards/api";
import { bookingName, bookingStatus } from "./booking";
import { cardPartText, cents as n, collectedCents, customerLabel, isoLocal, isSplit, linkLabel, money, paymentCents, payoutStatus, rowStatus, shortId, type MonitorKind, type MonitorRow } from "./model";
import { ACCOUNT_CSV } from "./row-account";
import { voucherKind, voucherName } from "./voucher";

/** The most rows a file holds (the web's MAX). */
export const EXPORT_MAX = 5000;

/** A guest list's first two columns, in this order. */
const WHO = ["Guest name", "Customer no."];

export type ExportKind = MonitorKind | "customers" | ViewsList | "payouts" | "bookings" | "reward-events";

/** One CSV column: its header and its cell. */
type CsvColumn<R> = { label: string; group?: string; cell: (row: R, timezone: string) => string };

const dash = (cents: number, currency: string) => (cents > 0 ? money(cents, currency) : "—");
const at = <R extends { at: string }>(label: string): CsvColumn<R> => ({ label, cell: (r, tz) => isoLocal(r.at, tz) });

/** The web's MONITOR_COLUMNS, as the CSV writes them. */
const MONITOR_CSV: Record<MonitorKind, CsvColumn<MonitorRow>[]> = {
  visits: [
    at("When"),
    { label: "Status", cell: (r) => (isSplit(r) ? `Split · ${n(r, "shares")}` : rowStatus("visits", r)) },
    { label: "Outside Mesita", cell: (r) => (isSplit(r) ? "—" : dash(n(r, "outside_cents"), r.currency)) },
    { label: "Card", group: "In Mesita", cell: (r) => (isSplit(r) ? "—" : dash(n(r, "card_cents"), r.currency)) },
    { label: "Credit", group: "In Mesita", cell: (r) => (isSplit(r) ? "—" : dash(n(r, "credit_cents"), r.currency)) },
    { label: "Tip", cell: (r) => dash(n(r, "tip_cents"), r.currency) },
    {
      label: "Total",
      cell: (r) => (isSplit(r) ? money(n(r, "shares_total_cents"), r.currency) : r.payload.bill_cents == null ? "—" : money(collectedCents(r), r.currency)),
    },
    { label: "Cashback", cell: (r) => dash(n(r, "cashback_cents"), r.currency) },
    { label: "Ticket", cell: (r) => (r.payload.ticket ? String(r.payload.ticket) : "—") },
    { label: "ID", cell: (r) => shortId(r.id) },
    ...ACCOUNT_CSV,
  ],
  vouchers: [
    { label: "Voucher", cell: (r) => voucherName(r.payload.voucher, voucherKind(r.payload.voucher_kind)) },
    at("When"),
    { label: "Paid", cell: (r) => money(n(r, "amount_cents"), r.currency) },
    { label: "Bonus", cell: (r) => dash(n(r, "bonus_cents"), r.currency) },
    { label: "Refunded", cell: (r) => dash(n(r, "refunded_cents"), r.currency) },
    { label: "Status", cell: (r) => rowStatus("vouchers", r) },
    { label: "ID", cell: (r) => shortId(r.id) },
    ...ACCOUNT_CSV,
  ],
  gifts: [
    { label: "To", cell: (r) => r.other ?? (r.payload.status === "open" ? "Not taken yet" : "—") },
    at("When"),
    { label: "Amount", cell: (r) => money(n(r, "amount_cents"), r.currency) },
    { label: "Status", cell: (r) => rowStatus("gifts", r) },
    { label: "ID", cell: (r) => shortId(r.id) },
    ...ACCOUNT_CSV,
  ],
  payments: [
    at("When"),
    { label: "Amount", cell: (r) => money(paymentCents(r), r.currency) },
    { label: "Status", cell: (r) => (r.payload.status === "paid" ? "Paid" : rowStatus("payments", r)) },
    { label: "Bill", cell: (r) => r.links.filter((l) => l.kind === "visit").map(linkLabel).join(" ") || "—" },
    { label: "ID", cell: (r) => shortId(r.id) },
    ...ACCOUNT_CSV,
  ],
};

/** The web's CUSTOMER_COLUMNS, as the CSV writes them. */
const CUSTOMER_CSV: CsvColumn<CustomerRow>[] = [
  { label: "Liked", cell: (c) => (c.saved ? "Yes" : "—") },
  { label: "Bills", cell: (c) => String(c.visits) },
  { label: "Spent", cell: (c) => money(c.spent_cents, c.currency) },
  { label: "Credit", cell: (c) => money(c.owed_cents, c.currency) },
  { label: "Vouchers", cell: (c) => String(c.vouchers) },
  { label: "Last seen", cell: (c, tz) => isoLocal(c.last_seen, tz) },
];
/** The money ones, gone from the file while Payments is off (MESITA-7700). */
const CUSTOMER_MONEY = ["Bills", "Spent", "Credit", "Vouchers"];

/** A CSV cell a spreadsheet will not run as a formula: only a complete
 *  number keeps a leading minus unquoted. */
function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) && !/^-?\d+([.,]\d+)?$/.test(v) ? `'${v}` : v;
}

/** The file's text: a BOM, then one line per row. */
export function csvText(rows: readonly (readonly string[])[]): string {
  const cell = (raw: string) => {
    const v = safeCell(raw);
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\n");
}

/** "mesita-bills-2026-12-08.csv". */
export function exportFileName(name: string, now: Date = new Date()): string {
  return `mesita-${name}-${now.toISOString().slice(0, 10)}.csv`;
}

async function monitorRows(placeId: string, kind: MonitorKind, filter: MonitorFilter): Promise<string[][]> {
  let cols = MONITOR_CSV[kind];
  const out: string[][] = [];
  let before: MonitorCursor = null;
  do {
    const page = await listMonitor(placeId, kind, { ...filter, period: currentPeriod() }, before, true);
    if (!out.length) {
      // MESITA-8065: the card part is a column only where the server sent it.
      if (page.rewards) cols = [...cols, { label: "Stamps", cell: (r) => cardPartText(r) }];
      out.push([...WHO, ...cols.map((c) => (c.group ? `${c.group} ${c.label}` : c.label))]);
    }
    for (const row of page.rows) {
      out.push([row.guest ?? "Deleted guest", row.customer ? customerLabel(row.customer) : "", ...cols.map((c) => c.cell(row, page.timezone))]);
    }
    before = page.next;
  } while (before && out.length <= EXPORT_MAX);
  return out;
}

async function customerRows(placeId: string, customer: string | null, paymentsOn: boolean): Promise<string[][]> {
  const columns = paymentsOn ? CUSTOMER_CSV : CUSTOMER_CSV.filter((c) => !CUSTOMER_MONEY.includes(c.label));
  const out: string[][] = [[...WHO, ...columns.map((c) => c.label)]];
  let before: CustomerCursor = null;
  do {
    const page = await listCustomers(placeId, customer, before, true, currentPeriod());
    for (const c of page.rows) out.push([c.guest, customerLabel(c.customer), ...columns.map((col) => col.cell(c, page.timezone))]);
    before = page.next;
  } while (before && out.length <= EXPORT_MAX);
  return out;
}

/** The views log answers no timezone: the page passes the place's. */
async function viewRows(placeId: string, list: ViewsList, customer: string | null, timezone: string): Promise<string[][]> {
  const out: string[][] = [[...WHO, "Date", "Instagram"]];
  let before: string | null = null;
  do {
    const page = await listViewsLog(placeId, list, customer, before, currentPeriod());
    for (const e of page.events) {
      out.push([e.person.name, e.customer ? customerLabel(e.customer) : "", isoLocal(e.at, timezone), e.person.handle ? `@${e.person.handle}` : ""]);
    }
    before = page.next ?? null;
  } while (before && out.length <= EXPORT_MAX);
  return out;
}

/** Payouts (the web's payoutRows, MESITA-6549; phone MESITA-6551): live
 *  from Stripe, page by page. A payout has no guest, so no Guest name or
 *  Customer no.; Started is ISO-8601 in the place's time, Arrives Stripe's
 *  own date, the amount in its minor unit with its currency. */
async function payoutRows(placeId: string, timezone: string): Promise<string[][]> {
  const out: string[][] = [["Bank", "Started", "Arrives", "Amount (minor unit)", "Currency", "Status", "Why it failed", "Payout ID", ...ACCOUNT_CSV.map((c) => c.label)]];
  let before: string | null = null;
  do {
    const r = await getPayouts(placeId, before, currentPeriod());
    if (r.state !== "ok") throw new Error(r.state === "no_account" ? "No Stripe account" : "Stripe did not answer");
    for (const p of r.payouts) {
      out.push([
        p.bank ?? "",
        p.created ? isoLocal(p.created, timezone) : "",
        p.arrival_date ? p.arrival_date.slice(0, 10) : "",
        String(p.amount_cents),
        p.currency.toUpperCase(),
        payoutStatus(p.status),
        p.failure_message ?? "",
        p.id,
        ...ACCOUNT_CSV.map((c) => c.cell(p)),
      ]);
    }
    before = r.next ?? null;
  } while (before && out.length <= EXPORT_MAX);
  return out;
}

/** Reservations (the web's BOOKING_COLUMNS, MESITA-7413): no member, so no
 *  Customer no.; the name the table is under. */
async function bookingRows(placeId: string): Promise<string[][]> {
  const out: string[][] = [["Name", "Table for", "People", "Asked", "Reference", "Notes", "Status"]];
  let before: BookingCursor = null;
  do {
    const page = await listBookings(placeId, before, currentPeriod());
    for (const r of page.rows) {
      out.push([bookingName(r), isoLocal(r.reserved_at, page.timezone), String(r.party_size), isoLocal(r.created_at, page.timezone), r.reference_code ?? "—", r.notes ?? "—", bookingStatus(r)?.label ?? "—"]);
    }
    before = page.next;
  } while (before && out.length <= EXPORT_MAX);
  return out;
}

const EVENT: Record<RewardEventRow["event"], string> = { joined: "Joined", visit: "Visit counted", given: "Reward given" };

/** Rewards (the web's REWARD_EVENT_COLUMNS, MESITA-7750). The card names a
 *  guest by first name and initial only, so Customer no. stays empty. */
async function rewardEventRows(placeId: string): Promise<string[][]> {
  const out: string[][] = [[...WHO, "When", "Visits", "Event"]];
  let before: number | null = null;
  do {
    const page = await listRewardEvents(placeId, before, currentPeriod());
    for (const r of page.rows) out.push([r.name ?? "Guest", "", isoLocal(r.at, page.timezone), `${r.visits} of ${r.visits_to_fill}`, EVENT[r.event]]);
    before = page.next;
  } while (before !== null && out.length <= EXPORT_MAX);
  return out;
}

/** Every row of one Monitor list, as the CSV's text. `filter.id` is the
 *  Customers page's one guest; `filter.customer` the other pages'. */
export async function exportCsv(placeId: string, kind: ExportKind, filter: MonitorFilter, timezone: string, paymentsOn = true): Promise<string> {
  const rows =
    kind === "customers"
      ? await customerRows(placeId, filter.id, paymentsOn)
      : kind === "views" || kind === "likes"
        ? await viewRows(placeId, kind, filter.customer, timezone)
        : kind === "payouts"
          ? await payoutRows(placeId, timezone)
          : kind === "bookings"
            ? await bookingRows(placeId)
            : kind === "reward-events"
              ? await rewardEventRows(placeId)
            : await monitorRows(placeId, kind, filter);
  return csvText(rows);
}

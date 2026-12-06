// The Monitor tables' columns (MESITA-4682, Pato: "THE CUSTOMERS PAGE CAN DO
// BE A TABLE … vouchers … gifts … visits too, express them in one table").
// One definition per table drives both the screen and the CSV export, so the
// two never drift. Every value is the server's; this only says it.

import { voucherName } from "@/lib/ticket-desk";
import {
  customerLabel,
  isoLocal,
  linkLabel,
  money,
  rowStatus,
  rowTicket,
  shortId,
  waiterName,
  when,
  type CustomerRow,
  type MonitorKind,
  type MonitorRow,
} from "@/lib/monitor";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";

export type TableKind = "visits" | "vouchers" | "gifts" | "payments";
export const TABLE_KINDS: readonly MonitorKind[] = ["visits", "vouchers", "gifts", "payments"];

/** What a bill collected: the printed bill plus the tip. */
export function collectedCents(row: MonitorRow): number {
  return n(row, "bill_cents") + n(row, "tip_cents");
}

export type Column<R> = {
  label: string;
  /** Right-aligned, tabular figures. */
  numeric?: boolean;
  /** `lng`: the console's language for a date on screen; the CSV export
   *  passes none and keeps English (MESITA-5954). */
  text: (row: R, timezone: string, lng?: string | null) => string;
  /** The cell is a ticket's status box in this catalog colour (the CSV keeps
   *  the word). */
  tone?: (row: R) => StatusColor | null;
  /** Columns that share this name sit under one header above them. */
  group?: string;
  /** The screen shows the column only when this holds for the rows it lists
   *  (MESITA-6032); none: always. */
  shown?: (rows: readonly R[]) => boolean;
  /** The CSV's value when it differs from the screen's: a date column writes
   *  ISO-8601 in the place's time with its offset (MESITA-6026). */
  csv?: (row: R, timezone: string) => string;
};

/** A column's CSV cell: its `csv` accessor, else its English words. */
export function csvText<R>(c: Column<R>, row: R, timezone: string): string {
  return c.csv ? c.csv(row, timezone) : c.text(row, timezone);
}

/** A date column: the screen's short time, the CSV's ISO instant. */
function whenColumn<R>(label: string, at: (row: R) => string): Column<R> {
  return { label, text: (r, tz, lng) => when(at(r), tz, lng), csv: (r, tz) => isoLocal(at(r), tz) };
}

const n = (row: MonitorRow, k: string) => Number(row.payload[k] ?? 0);
const dash = (cents: number, currency: string) => (cents > 0 ? money(cents, currency) : "—");
const isSplit = (row: MonitorRow) => row.payload.split === true;
/** The Status cell of a ticket table: the catalog's colour for the row. */
const tone = (kind: TableKind) => (row: MonitorRow) => rowTicket(kind, row)?.color ?? null;

/** The guest cell's words, for the CSV (the screen draws face and name). */
export function guestText(row: MonitorRow): string {
  return row.guest ?? "Deleted guest";
}

export const MONITOR_COLUMNS: Record<TableKind, Column<MonitorRow>[]> = {
  // How each bill was paid (MESITA-4684, Pato: "Like amount paid in x, in y,
  // in z … the tip is another type of payment"): Card, Outside and Credit
  // under one Bill header, read from the bill row (MESITA-4682); the tip
  // stands apart.
  visits: [
    whenColumn<MonitorRow>("When", (r) => r.at),
    { label: "Status", text: (r) => (isSplit(r) ? `Split · ${n(r, "shares")}` : rowStatus("visits", r)), tone: tone("visits") },
    // CREDIT OR CASH, NEVER CARD (Pato, 2026-11-22, MESITA-4703: "credits or
    // cash, but never mesita pay, mesita pay only for vouchers"): no Card
    // column; Cash is what was paid outside (cash or the place's terminal).
    { label: "Cash", group: "Bill", numeric: true, text: (r) => (isSplit(r) ? "—" : dash(n(r, "outside_cents"), r.currency)) },
    { label: "Credit", group: "Bill", numeric: true, text: (r) => (isSplit(r) ? "—" : dash(n(r, "credit_cents"), r.currency)) },
    { label: "Tip", numeric: true, text: (r) => dash(n(r, "tip_cents"), r.currency) },
    {
      label: "Total",
      numeric: true,
      text: (r) =>
        isSplit(r)
          ? money(n(r, "shares_total_cents"), r.currency)
          : r.payload.bill_cents == null
            ? "—"
            : money(collectedCents(r), r.currency),
    },
    // The credit this bill earned (MESITA-4698), from the bill's cashback entry;
    // shown only while some listed bill earned one (MESITA-6032), so a place
    // with cashback off has no empty column, and an old bill still reads.
    {
      label: "Cashback",
      numeric: true,
      text: (r) => dash(n(r, "cashback_cents"), r.currency),
      shown: (rows) => rows.some((r) => n(r, "cashback_cents") > 0),
    },
    { label: "Ticket", text: (r) => (r.payload.ticket ? String(r.payload.ticket) : "—") },
    // MESITA-5799: the waiter code that handled the bill, by its name; empty
    // for a visit no code was entered on.
    { label: "Waiter", text: (r) => waiterName(r) ?? "—" },
    { label: "ID", text: (r) => shortId(r.id) },
  ],
  vouchers: [
    { label: "Voucher", text: (r) => voucherName((r.payload.voucher as string | null) ?? null) },
    whenColumn<MonitorRow>("When", (r) => r.at),
    { label: "Paid", numeric: true, text: (r) => money(n(r, "amount_cents"), r.currency) },
    { label: "Bonus", numeric: true, text: (r) => dash(n(r, "bonus_cents"), r.currency) },
    { label: "Refunded", numeric: true, text: (r) => dash(n(r, "refunded_cents"), r.currency) },
    { label: "Status", text: (r) => rowStatus("vouchers", r), tone: tone("vouchers") },
    { label: "ID", text: (r) => shortId(r.id) },
  ],
  gifts: [
    { label: "To", text: (r) => r.other ?? (r.payload.status === "open" ? "Not taken yet" : "—") },
    whenColumn<MonitorRow>("When", (r) => r.at),
    { label: "Amount", numeric: true, text: (r) => money(n(r, "amount_cents"), r.currency) },
    { label: "Status", text: (r) => rowStatus("gifts", r), tone: tone("gifts") },
    { label: "ID", text: (r) => shortId(r.id) },
  ],
  // Stripe card charges only (MESITA-4682, Pato: "just mention the Stripe
  // Payments events"): no refund columns.
  payments: [
    whenColumn<MonitorRow>("When", (r) => r.at),
    { label: "Amount", numeric: true, text: (r) => money(n(r, "card_cents") + n(r, "tip_cents"), r.currency) },
    { label: "Status", text: (r) => (r.payload.status === "paid" ? "Paid" : rowStatus("payments", r)) },
    { label: "Visit", text: (r) => r.links.filter((l) => l.kind === "visit").map(linkLabel).join(" ") || "—" },
    { label: "ID", text: (r) => shortId(r.id) },
  ],
};

/** The columns the screen shows for these rows (MESITA-6032). */
export function columnsFor(kind: TableKind, rows: readonly MonitorRow[]): Column<MonitorRow>[] {
  return MONITOR_COLUMNS[kind].filter((c) => !c.shown || c.shown(rows));
}

export const CUSTOMER_COLUMNS: Column<CustomerRow>[] = [
  { label: "Saved", text: (c) => (c.saved ? "Yes" : "—") },
  { label: "Visits", numeric: true, text: (c) => String(c.visits) },
  { label: "Spent", numeric: true, text: (c) => money(c.spent_cents, c.currency) },
  { label: "Credit", numeric: true, text: (c) => money(c.owed_cents, c.currency) },
  { label: "Vouchers", numeric: true, text: (c) => String(c.vouchers) },
  whenColumn<CustomerRow>("Last seen", (c) => c.last_seen),
];

export function customerGuestText(c: CustomerRow): string {
  return `${c.guest} (${customerLabel(c.customer)})`;
}

/** A CSV cell a spreadsheet will not run as a formula: only a complete
 *  number keeps a leading minus unquoted (MESITA-6032). */
export function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) && !/^-?\d+([.,]\d+)?$/.test(v) ? `'${v}` : v;
}

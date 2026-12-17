// The Monitor tables' columns (MESITA-4682, Pato: "THE CUSTOMERS PAGE CAN DO
// BE A TABLE … vouchers … gifts … visits too, express them in one table").
// One definition per table drives both the screen and the CSV export, so the
// two never drift. Every value is the server's; this only says it.

import { voucherName } from "@/lib/ticket-desk";
import {
  collectedCents,
  isoLocal,
  isSplit,
  linkLabel,
  money,
  payloadNumber,
  paymentCents,
  rowStatus,
  rowTicket,
  shortId,
  when,
  type CustomerRow,
  type MonitorKind,
  type MonitorRow,
} from "@/lib/monitor";
import { COMMERCE_ACCOUNT, STRIPE_ACCOUNT } from "@/lib/row-account";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";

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
  /** In the CSV export only, never on screen (MESITA-6549). */
  csvOnly?: true;
  /** Columns that share this name sit under one header above them. */
  group?: string;
  /** The CSV's value when it differs from the screen's: a date column writes
   *  ISO-8601 in the place's time with its offset (MESITA-6026). */
  csv?: (row: R, timezone: string) => string;
  /** Below `lg` a table is one card of rows (MESITA-6550): `main` is the
   *  amount on the right (else the last numeric column), `sub` joins the grey
   *  line under the name, `hide` leaves the phone row (the modal still says
   *  it). Every other column is a label-and-value line under the row. */
  phone?: "main" | "sub" | "hide";
  /** The figure's ink on screen (MESITA-6544, Bids: money the place
   *  receives green, credit it owes red); the CSV is plain. */
  ink?: "green" | "red";
};

/** A column's ink as a class. */
export const INK: Record<NonNullable<Column<unknown>["ink"]>, string> = {
  green: "text-status-green-foreground font-semibold",
  red: "text-status-red-foreground font-semibold",
};

/** A column's CSV cell: its `csv` accessor, else its English words. */
export function csvText<R>(c: Column<R>, row: R, timezone: string): string {
  return c.csv ? c.csv(row, timezone) : c.text(row, timezone);
}

/** A date column: the screen's short time, the CSV's ISO instant. */
function whenColumn<R>(label: string, at: (row: R) => string): Column<R> {
  return { label, phone: "sub", text: (r, tz, lng) => when(at(r), tz, lng), csv: (r, tz) => isoLocal(at(r), tz) };
}

const dash = (cents: number, currency: string) => (cents > 0 ? money(cents, currency) : "—");
/** The Status cell of a ticket table: the catalog's colour for the row. */
const tone = (kind: MonitorKind) => (row: MonitorRow) => rowTicket(kind, row)?.color ?? null;

/** The guest cell's words, for the CSV (the screen draws face and name). */
export function guestText(row: MonitorRow): string {
  return row.guest ?? "Deleted guest";
}

export const MONITOR_COLUMNS: Record<MonitorKind, Column<MonitorRow>[]> = {
  // How each bill was paid (MESITA-4684, Pato: "Like amount paid in x, in y,
  // in z … the tip is another type of payment"): outside Mesita, or in Mesita
  // by card or credit (MESITA-7272), read from the bill row (MESITA-4682); the tip stands apart.
  visits: [
    whenColumn<MonitorRow>("When", (r) => r.at),
    // Pato, 2026-12-17: "outside mesita, inside mesita with card or with
    // credits … describe things as they are". Outside is cash or the place's own
    // card terminal: Mesita never knows which.
    { label: "Outside Mesita", numeric: true, text: (r) => (isSplit(r) ? "—" : dash(payloadNumber(r, "outside_cents"), r.currency)) },
    { label: "Card", group: "In Mesita", numeric: true, text: (r) => (isSplit(r) ? "—" : dash(payloadNumber(r, "card_cents"), r.currency)) },
    { label: "Credit", group: "In Mesita", numeric: true, text: (r) => (isSplit(r) ? "—" : dash(payloadNumber(r, "credit_cents"), r.currency)) },
    { label: "Tip", numeric: true, text: (r) => dash(payloadNumber(r, "tip_cents"), r.currency) },
    {
      label: "Total",
      numeric: true,
      phone: "main",
      text: (r) =>
        isSplit(r)
          ? money(payloadNumber(r, "shares_total_cents"), r.currency)
          : r.payload.bill_cents == null
            ? "—"
            : money(collectedCents(r), r.currency),
    },
    // The credit this bill earned (MESITA-4698), from the bill's cashback entry.
    // The CSV keeps it (MESITA-6032); the Visits screen is VisitRows, whose
    // modal shows it only on a visit that earned one (MESITA-6065).
    { label: "Cashback", numeric: true, csvOnly: true, text: (r) => dash(payloadNumber(r, "cashback_cents"), r.currency) },
    { label: "Ticket", csvOnly: true, text: (r) => (r.payload.ticket ? String(r.payload.ticket) : "—") },
    { label: "ID", text: (r) => shortId(r.id) },
    // The one status box, at the right of every table (MESITA-6549).
    { label: "Status", text: (r) => (isSplit(r) ? `Split · ${payloadNumber(r, "shares")}` : rowStatus("visits", r)), tone: tone("visits") },
    COMMERCE_ACCOUNT,
    STRIPE_ACCOUNT,
  ],
  vouchers: [
    { label: "Voucher", text: (r) => voucherName((r.payload.voucher as string | null) ?? null) },
    whenColumn<MonitorRow>("When", (r) => r.at),
    { label: "Paid", numeric: true, phone: "main", text: (r) => money(payloadNumber(r, "amount_cents"), r.currency) },
    { label: "Bonus", numeric: true, text: (r) => dash(payloadNumber(r, "bonus_cents"), r.currency) },
    { label: "Refunded", numeric: true, text: (r) => dash(payloadNumber(r, "refunded_cents"), r.currency) },
    { label: "ID", text: (r) => shortId(r.id) },
    { label: "Status", text: (r) => rowStatus("vouchers", r), tone: tone("vouchers") },
    COMMERCE_ACCOUNT,
    STRIPE_ACCOUNT,
  ],
  gifts: [
    // On a phone the row reads "Ana to Luis Mora" (MESITA-6550), so no To line.
    { label: "To", phone: "hide", text: (r) => r.other ?? (r.payload.status === "open" ? "Not taken yet" : "—") },
    whenColumn<MonitorRow>("When", (r) => r.at),
    { label: "Amount", numeric: true, text: (r) => money(payloadNumber(r, "amount_cents"), r.currency) },
    { label: "ID", text: (r) => shortId(r.id) },
    { label: "Status", text: (r) => rowStatus("gifts", r), tone: tone("gifts") },
    COMMERCE_ACCOUNT,
    STRIPE_ACCOUNT,
  ],
  // Stripe card charges only (MESITA-4682, Pato: "just mention the Stripe
  // Payments events"): no refund columns.
  payments: [
    whenColumn<MonitorRow>("When", (r) => r.at),
    { label: "Amount", numeric: true, text: (r) => money(paymentCents(r), r.currency) },
    { label: "Visit", text: (r) => r.links.filter((l) => l.kind === "visit").map(linkLabel).join(" ") || "—" },
    { label: "ID", text: (r) => shortId(r.id) },
    // A card payment is not a ticket: its status is a word, not a box.
    { label: "Status", text: (r) => (r.payload.status === "paid" ? "Paid" : rowStatus("payments", r)) },
    COMMERCE_ACCOUNT,
    STRIPE_ACCOUNT,
  ],
};

export const CUSTOMER_COLUMNS: Column<CustomerRow>[] = [
  { label: "Liked", text: (c) => (c.saved ? "Yes" : "—") },
  { label: "Visits", numeric: true, text: (c) => String(c.visits) },
  { label: "Spent", numeric: true, text: (c) => money(c.spent_cents, c.currency) },
  { label: "Credit", numeric: true, phone: "main", text: (c) => money(c.owed_cents, c.currency) },
  { label: "Vouchers", numeric: true, text: (c) => String(c.vouchers) },
  whenColumn<CustomerRow>("Last seen", (c) => c.last_seen),
];

/** A CSV cell a spreadsheet will not run as a formula: only a complete
 *  number keeps a leading minus unquoted (MESITA-6032). */
export function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) && !/^-?\d+([.,]\d+)?$/.test(v) ? `'${v}` : v;
}

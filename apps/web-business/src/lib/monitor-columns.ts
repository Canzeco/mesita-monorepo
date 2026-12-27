// The Monitor tables' columns (MESITA-4682, Pato: "THE CUSTOMERS PAGE CAN DO
// BE A TABLE … vouchers … gifts … visits too, express them in one table").
// One definition per table drives both the screen and the CSV export, so the
// two never drift. Every value is the server's; this only says it.

import { voucherKind, voucherName } from "@/lib/ticket-desk";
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
  cardPartText,
} from "@/lib/monitor";
import { COMMERCE_ACCOUNT, STRIPE_ACCOUNT } from "@/lib/row-account";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { word } from "@/i18n/word";

export type Column<R> = {
  /** What the code knows the column by; its label is a text an admin can change. */
  id?: "when" | "id" | "to" | "status" | "credit" | "lastSeen";
  label: string;
  /** A money figure of the Payments capability: gone while it is off (MESITA-7700). */
  money?: true;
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
  /** A visit's card part (MESITA-8065): only in a list that carries it (`withCardPart`). */
  card?: true;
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
function whenColumn<R>(id: "when" | "lastSeen", key: string, at: (row: R) => string): Column<R> {
  return { id, get label() { return word(key); }, phone: "sub", text: (r, tz, lng) => when(at(r), tz, lng), csv: (r, tz) => isoLocal(at(r), tz) };
}

const dash = (cents: number, currency: string) => (cents > 0 ? money(cents, currency) : "—");
/** The Status cell of a ticket table: the catalog's colour for the row. */
const tone = (kind: MonitorKind) => (row: MonitorRow) => rowTicket(kind, row)?.color ?? null;

/** The columns of a list: the card part only where the server sent it (MESITA-8065). */
export function withCardPart<R>(columns: Column<R>[], on: boolean | undefined): Column<R>[] {
  return on === true ? columns : columns.filter((c) => !c.card);
}

/** The guest cell's words, for the CSV (the screen draws face and name). */
export function guestText(row: MonitorRow): string {
  return row.guest ?? word("monitor.label.deletedGuest");
}

export const MONITOR_COLUMNS: Record<MonitorKind, Column<MonitorRow>[]> = {
  // How each bill was paid (MESITA-4684, Pato: "Like amount paid in x, in y,
  // in z … the tip is another type of payment"): outside Mesita, or in Mesita
  // by card or credit (MESITA-7272), read from the bill row (MESITA-4682); the tip stands apart.
  visits: [
    whenColumn<MonitorRow>("when", "common.label.when", (r) => r.at),
    // Pato, 2026-12-17: "outside mesita, inside mesita with card or with
    // credits … describe things as they are". Outside is cash or the place's own
    // card terminal: Mesita never knows which.
    { get label() { return word("monitor.label.outsideMesita"); }, numeric: true, text: (r) => (isSplit(r) ? "—" : dash(payloadNumber(r, "outside_cents"), r.currency)) },
    { get label() { return word("monitor.label.card"); }, get group() { return word("monitor.label.inMesita"); }, numeric: true, text: (r) => (isSplit(r) ? "—" : dash(payloadNumber(r, "card_cents"), r.currency)) },
    { get label() { return word("monitor.label.credit"); }, get group() { return word("monitor.label.inMesita"); }, numeric: true, text: (r) => (isSplit(r) ? "—" : dash(payloadNumber(r, "credit_cents"), r.currency)) },
    { get label() { return word("monitor.label.tip"); }, numeric: true, text: (r) => dash(payloadNumber(r, "tip_cents"), r.currency) },
    {
      get label() { return word("monitor.label.total"); },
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
    { get label() { return word("monitor.label.cashback"); }, numeric: true, csvOnly: true, text: (r) => dash(payloadNumber(r, "cashback_cents"), r.currency) },
    { get label() { return word("monitor.label.ticket2"); }, csvOnly: true, text: (r) => (r.payload.ticket ? String(r.payload.ticket) : "—") },
    // MESITA-8065: what the visit did on the guest's card, "4 of 7 · Story".
    { card: true, get label() { return word("monitor.label.stamps"); }, text: (r) => cardPartText(r) },
    { id: "id", get label() { return word("monitor.label.id"); }, text: (r) => shortId(r.id) },
    // The one status box, at the right of every table (MESITA-6549).
    { id: "status", get label() { return word("common.label.status"); }, text: (r) => (isSplit(r) ? word("monitor.label.split", { shares: payloadNumber(r, "shares") }) : rowStatus("visits", r)), tone: tone("visits") },
    COMMERCE_ACCOUNT,
    STRIPE_ACCOUNT,
  ],
  vouchers: [
    { get label() { return word("monitor.label.voucher"); }, text: (r) => voucherName((r.payload.voucher as string | null) ?? null, voucherKind(r.payload.voucher_kind)) },
    whenColumn<MonitorRow>("when", "common.label.when", (r) => r.at),
    { get label() { return word("monitor.label.paid"); }, numeric: true, phone: "main", text: (r) => money(payloadNumber(r, "amount_cents"), r.currency) },
    { get label() { return word("monitor.label.bonus"); }, numeric: true, text: (r) => dash(payloadNumber(r, "bonus_cents"), r.currency) },
    { get label() { return word("monitor.label.refunded"); }, numeric: true, text: (r) => dash(payloadNumber(r, "refunded_cents"), r.currency) },
    { id: "id", get label() { return word("monitor.label.id"); }, text: (r) => shortId(r.id) },
    { id: "status", get label() { return word("common.label.status"); }, text: (r) => rowStatus("vouchers", r), tone: tone("vouchers") },
    COMMERCE_ACCOUNT,
    STRIPE_ACCOUNT,
  ],
  gifts: [
    // On a phone the row reads "Ana to Luis Mora" (MESITA-6550), so no To line.
    { id: "to", get label() { return word("monitor.label.to"); }, phone: "hide", text: (r) => r.other ?? (r.payload.status === "open" ? word("monitor.label.notTakenYet") : "—") },
    whenColumn<MonitorRow>("when", "common.label.when", (r) => r.at),
    { get label() { return word("common.label.amount"); }, numeric: true, text: (r) => money(payloadNumber(r, "amount_cents"), r.currency) },
    { id: "id", get label() { return word("monitor.label.id"); }, text: (r) => shortId(r.id) },
    { id: "status", get label() { return word("common.label.status"); }, text: (r) => rowStatus("gifts", r), tone: tone("gifts") },
    COMMERCE_ACCOUNT,
    STRIPE_ACCOUNT,
  ],
  // Stripe card charges only (MESITA-4682, Pato: "just mention the Stripe
  // Payments events"): no refund columns.
  payments: [
    whenColumn<MonitorRow>("when", "common.label.when", (r) => r.at),
    { get label() { return word("common.label.amount"); }, numeric: true, text: (r) => money(paymentCents(r), r.currency) },
    { get label() { return word("monitor.label.bill"); }, text: (r) => r.links.filter((l) => l.kind === "visit").map(linkLabel).join(" ") || "—" },
    { id: "id", get label() { return word("monitor.label.id"); }, text: (r) => shortId(r.id) },
    // A card payment is not a ticket: its status is a word, not a box.
    { id: "status", get label() { return word("common.label.status"); }, text: (r) => (r.payload.status === "paid" ? word("monitor.label.paid") : rowStatus("payments", r)) },
    COMMERCE_ACCOUNT,
    STRIPE_ACCOUNT,
  ],
};

export const CUSTOMER_COLUMNS: Column<CustomerRow>[] = [
  { get label() { return word("monitor.label.liked"); }, text: (c) => (c.saved ? word("monitor.label.yes") : "—") },
  { money: true, get label() { return word("common.label.bills"); }, numeric: true, text: (c) => String(c.visits) },
  { money: true, get label() { return word("monitor.label.spent"); }, numeric: true, text: (c) => money(c.spent_cents, c.currency) },
  { money: true, id: "credit", get label() { return word("monitor.label.credit"); }, numeric: true, phone: "main", text: (c) => money(c.owed_cents, c.currency) },
  { money: true, get label() { return word("common.label.vouchers"); }, numeric: true, text: (c) => String(c.vouchers) },
  whenColumn<CustomerRow>("lastSeen", "monitor.label.lastSeen", (c) => c.last_seen),
];

/** A guest's columns: without the money ones while Payments is off (MESITA-7700). */
export function customerColumns(paymentsOn: boolean): Column<CustomerRow>[] {
  return paymentsOn ? CUSTOMER_COLUMNS : CUSTOMER_COLUMNS.filter((c) => !c.money);
}

/** A CSV cell a spreadsheet will not run as a formula: only a complete
 *  number keeps a leading minus unquoted (MESITA-6032). */
export function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) && !/^-?\d+([.,]\d+)?$/.test(v) ? `'${v}` : v;
}

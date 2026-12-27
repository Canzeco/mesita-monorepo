// Monitor's status words and amounts (monitor.ts): a row's ticket status from
// the catalog, a payment's or payout's own word, and the figure a row says.
import {
  ticketStatus,
  VISIT_CANCEL_REASONS,
  voucherRefundedLabel,
  type StatusColor,
  type TicketType,
} from "@mesita/place-profile/lib/ticket-catalog";
import type { TFunction } from "i18next";
import { EN_T } from "@/i18n/english";
import { word } from "@/i18n/word";
import { money, raw } from "@/lib/monitor-format";
import type { MonitorKind, MonitorRow } from "@/lib/monitor-types";

// ── Status words ────────────────────────────────────────────────────────
// A visit, a voucher and a gift are tickets: their word and colour come from
// the ticket status catalog (MESITA-5581), keyed by the `ticket_status` the
// server sends in the payload (MESITA-5544). Payments and payouts are not
// tickets and keep their own words.

const TICKET_TYPE: Partial<Record<MonitorKind, TicketType>> = { visits: "visit", vouchers: "voucher", gifts: "gift" };

/** A ticket's status as the catalog says it: the word and its colour. */
type RowTicket = { label: string; color: StatusColor };

/** The catalog status of a Visits, Vouchers or Gifts row; null on a kind that
 *  is not a ticket. A key the catalog does not hold (a server older or newer
 *  than this app) reads as its raw word in grey, never blank. A voucher
 *  refunded in part says the part, "Refunded MX$200 of MX$1,000", on the
 *  screen and in the CSV alike (MESITA-5643): a part refund never reads as a
 *  whole one. */
export function rowTicket(kind: MonitorKind, row: MonitorRow): RowTicket | null {
  const type = TICKET_TYPE[kind];
  if (!type) return null;
  const p = row.payload;
  // MESITA-8065: a stamp on a day the guest paid no bill here.
  if (isStampOnly(row)) return { label: word("monitor.noBill"), color: "grey" };
  const key = p.ticket_status;
  const status = typeof key === "string" ? ticketStatus(type, key) : null;
  if (!status) return { label: raw(key ?? p.status), color: "grey" };
  if (type === "voucher" && status.key === "refunded") {
    const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const label = voucherRefundedLabel(
      { amount_cents: cents(p.amount_cents), refunded_cents: cents(p.refunded_cents) },
      (c) => money(c, row.currency),
    );
    return { label, color: status.color };
  }
  return { label: status.label, color: status.color };
}

/** Why a visit ended Cancelled, in the catalog's words; null on any other
 *  visit. The server sends the reason's key as `cancel_reason`. */
export function cancelReason(row: MonitorRow, t: TFunction = EN_T): string | null {
  const key = row.payload.cancel_reason;
  if (typeof key !== "string") return null;
  // The catalog carries the same sentences as VISIT_CANCEL_REASONS (en), and
  // es-MX beside them (MESITA-5954).
  return Object.hasOwn(VISIT_CANCEL_REASONS, key) ? t(`monitor.reason.${key}`) : raw(key);
}

/** A payload string with something in it, trimmed; else null. */
function filled(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** The waiter's note on a cancelled visit (MESITA-5799), exactly as written;
 *  null on any other visit or with none. Free text from the waiter: a screen
 *  prints it as text, never as markup. */
export function cancelNote(row: MonitorRow): string | null {
  return cancelReason(row) ? filled(row.payload.cancel_note) : null;
}

const PAYMENT: Record<string, string> = {
  opening: "Opening",
  open: "Open",
  paid: "Paid",
  failed: "Failed",
  expired: "Expired",
  refunded: "Refunded",
  partly_refunded: "Partly refunded",
  needs_review: "Needs review",
};
const PAYOUT: Record<string, string> = {
  paid: "Paid",
  in_transit: "In transit",
  pending: "Pending",
  failed: "Failed",
  canceled: "Canceled",
};
export function payoutStatus(status: string): string {
  return PAYOUT[status] ?? raw(status);
}

/** The one status word on a row: a ticket's from the catalog, a payment's
 *  own. */
export function rowStatus(kind: MonitorKind, row: MonitorRow): string {
  const ticket = rowTicket(kind, row);
  if (ticket) return ticket.label;
  return PAYMENT[String(row.payload.status)] ?? raw(row.payload.status);
}

/** A figure the server sent in the row's payload; a missing one reads 0. */
export function payloadNumber(row: MonitorRow, key: string): number {
  return Number(row.payload[key] ?? 0);
}

/** A visit whose bill the guests split: its shares, not its bill, are what
 *  it collected. */
export function isSplit(row: MonitorRow): boolean {
  return row.payload.split === true;
}

/** What a bill collected: the printed bill plus the tip. */
export function collectedCents(row: MonitorRow): number {
  return payloadNumber(row, "bill_cents") + payloadNumber(row, "tip_cents");
}

/** A payment's Amount (MESITA-6038): what was charged on the card, the bill's
 *  card part plus the tip. Payments lists Stripe card charges only
 *  (MESITA-4682), so the table's Amount column, the modal's big figure and
 *  the CSV all read this one number; the credit and cash parts are never
 *  added in. */
export function paymentCents(row: MonitorRow): number {
  return payloadNumber(row, "card_cents") + payloadNumber(row, "tip_cents");
}

/** The row's amount, in the row's currency: the figure its table's Amount,
 *  Total or Paid column says. */
export function rowAmount(kind: MonitorKind, row: MonitorRow, t: TFunction = EN_T): string {
  if (kind === "visits") return row.payload.bill_cents == null ? t("monitor.waitingBill") : money(collectedCents(row), row.currency);
  if (kind === "payments") return money(paymentCents(row), row.currency);
  return money(payloadNumber(row, "amount_cents"), row.currency);
}

// ── A visit's card part (MESITA-8065) ───────────────────────────────────────
// One row a visit: the bill, and what the visit did on the guest's Loyalty
// Card. The server sends it as `payload.reward` where Rewards is on.

/** `visits` is the count the card reached; null when the visit only gave the reward. */
export type CardPart = { visits: number | null; visits_to_fill: number | null; story: boolean; full: boolean; given: boolean };

export function cardPart(row: MonitorRow): CardPart | null {
  const r = row.payload.reward;
  if (!r || typeof r !== "object") return null;
  const p = r as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return { visits: n(p.visits), visits_to_fill: n(p.visits_to_fill), story: p.story === true, full: p.full === true, given: p.given === true };
}

/** A row that is a stamp alone: the guest's card was scanned and no bill was paid that day. */
export function isStampOnly(row: MonitorRow): boolean {
  return row.payload.status === "reward";
}

/** "4 of 7 · Story · Reward given"; "—" on a visit that did nothing on a card. */
export function cardPartText(row: MonitorRow): string {
  const part = cardPart(row);
  if (!part) return "—";
  const words = [
    part.visits !== null ? word("monitor.card.count", { n: part.visits, total: part.visits_to_fill ?? part.visits }) : null,
    part.story ? word("monitor.card.story") : null,
    part.given ? word("monitor.card.given") : part.full ? word("monitor.card.full") : null,
  ].filter((w): w is string => w !== null);
  return words.join(" · ") || "—";
}

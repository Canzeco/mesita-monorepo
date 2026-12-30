// Monitor's words and formats (web-business lib/monitor.ts): the server
// sends raw values, this says them. Money and ticket statuses come from the
// generated place-profile modules, so they read exactly as on the web.

import { moneyLabel } from "@/generated/shared/lib/money";
import { STATUS_COLORS, ticketStatus, VISIT_CANCEL_REASONS, voucherRefundedLabel, type StatusColor, type TicketType } from "@/generated/shared/lib/ticket-catalog";

import { placeRoot } from "../access/menu";
import type { BusinessT } from "../access/words";
import type { RowAccount } from "./row-account";

export type { StatusColor };
type CurrencyTotal = { currency: string; cents: number };
export type Face = { avatar_url: string | null; instagram: boolean } | null;

export type MonitorKind = "visits" | "vouchers" | "gifts" | "payments";
type LinkKind = "visit" | "payment" | "voucher" | "credit";
export type MonitorLink = { kind: LinkKind; id: string };

/** "MX$1,200": the one money format, in the currency given. */
export function money(cents: number, currency: string): string {
  return moneyLabel(cents, currency);
}

/** A total per currency, one line each; a dash with none. */
export function moneyLines(totals: readonly CurrencyTotal[] | null | undefined): string {
  return totals?.length ? totals.map((t) => money(t.cents, t.currency)).join("\n") : "—";
}

/** "1,234": a count. */
export function count(n: number): string {
  return n.toLocaleString("en-US");
}

const ENGLISH_DATES = "en-GB";
function dateLocale(lng: string | null | undefined): string {
  if (!lng || lng === "en") return ENGLISH_DATES;
  try {
    new Intl.DateTimeFormat(lng);
    return lng;
  } catch {
    return ENGLISH_DATES;
  }
}

/** "21 Nov, 14:32"; the year only when it is not this year; a dash for a
 *  stamp that does not parse. */
export function when(iso: string, timezone: string, lng?: string | null): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const thisYear = new Date().toLocaleString(ENGLISH_DATES, { year: "numeric", timeZone: timezone });
  const year = d.toLocaleString(ENGLISH_DATES, { year: "numeric", timeZone: timezone });
  const dayPart = d.toLocaleString(dateLocale(lng), { day: "numeric", month: "short", timeZone: timezone });
  const time = d.toLocaleString(ENGLISH_DATES, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: timezone });
  return `${dayPart}${year === thisYear ? "" : ` ${year}`}, ${time}`;
}

/** "23 Nov". */
export function day(iso: string, timezone: string, lng?: string | null): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(dateLocale(lng), { day: "numeric", month: "short", timeZone: timezone });
}

/** A private member's open or like (MESITA-8185) carries its UTC day alone:
 *  "20 Dec", never an hour. Any other event reads as `when`. */
export function eventWhen(e: { at: string; day?: string }, timezone: string, lng?: string | null): string {
  if (!e.day) return when(e.at, timezone, lng);
  const year = e.day.slice(0, 4);
  return `${day(`${e.day}T12:00:00Z`, "UTC", lng)}${year === String(new Date().getUTCFullYear()) ? "" : ` ${year}`}`;
}

/** "2026-11-21T14:32:05-06:00": an instant in the place's own time, for CSV. */
export function isoLocal(iso: string, timezone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const local = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
  const offset = Math.round((Date.parse(`${local}Z`) - Math.floor(d.getTime() / 1000) * 1000) / 60000);
  const abs = Math.abs(offset);
  return `${local}${offset < 0 ? "-" : "+"}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/** "#A1B2C3": the first six hex of an id. */
export function shortId(id: string): string {
  return `#${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

/** "Customer #A1B2C3": the first six of the per-place guest key. */
export function customerLabel(customer: string): string {
  return `Customer #${customer.slice(0, 6).toUpperCase()}`;
}

/** "#A1B2C3": the guest's short code under their name on a Monitor row. */
export function customerCode(customer: string): string {
  return `#${customer.slice(0, 6).toUpperCase()}`;
}

/** A raw value nobody mapped yet, in sentence case; never blank. */
export function raw(v: unknown): string {
  const s = String(v ?? "").replace(/_/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : "Unknown";
}

export type MonitorRow = {
  id: string;
  at: string;
  rank: number;
  customer: string | null;
  other_customer: string | null;
  guest: string | null;
  other: string | null;
  face?: Face;
  other_face?: Face;
  currency: string;
  payload: Record<string, unknown>;
  links: MonitorLink[];
  /** The Merchant account and the Stripe account it happened on (MESITA-7160). */
  account?: RowAccount;
};

const TICKET_TYPE: Partial<Record<MonitorKind, TicketType>> = { visits: "visit", vouchers: "voucher", gifts: "gift" };
type RowTicket = { label: string; color: StatusColor };

/** The catalog's grey (green, amber, blue, grey, red): a status it does not hold. */
const UNKNOWN_COLOR: StatusColor = STATUS_COLORS[3];

/** A Visits, Vouchers or Gifts row's catalog status; a part refund says the part. */
export function rowTicket(kind: MonitorKind, row: MonitorRow): RowTicket | null {
  const type = TICKET_TYPE[kind];
  if (!type) return null;
  const p = row.payload;
  // MESITA-8065: a stamp on a day the guest paid no bill here.
  if (isStampOnly(row)) return { label: "No bill", color: UNKNOWN_COLOR };
  const key = p.ticket_status;
  const status = typeof key === "string" ? ticketStatus(type, key) : null;
  if (!status) return { label: raw(key ?? p.status), color: UNKNOWN_COLOR };
  if (type === "voucher" && status.key === "refunded") {
    const cents = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    return { label: voucherRefundedLabel({ amount_cents: cents(p.amount_cents), refunded_cents: cents(p.refunded_cents) }, (c) => money(c, row.currency)), color: status.color };
  }
  return { label: status.label, color: status.color };
}

/** Why a visit ended Cancelled; null on any other visit. */
export function cancelReason(row: MonitorRow, t: BusinessT): string | null {
  const key = row.payload.cancel_reason;
  if (typeof key !== "string") return null;
  return Object.hasOwn(VISIT_CANCEL_REASONS, key) ? t(`monitor.reason.${key}`) : raw(key);
}

/** The waiter's note on a cancelled visit, as written. */
export function cancelNote(row: MonitorRow, t: BusinessT): string | null {
  const v = row.payload.cancel_note;
  return cancelReason(row, t) && typeof v === "string" && v.trim() ? v.trim() : null;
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
const PAYOUT: Record<string, string> = { paid: "Paid", in_transit: "In transit", pending: "Pending", failed: "Failed", canceled: "Canceled" };

export function payoutStatus(status: string): string {
  return PAYOUT[status] ?? raw(status);
}

export function rowStatus(kind: MonitorKind, row: MonitorRow): string {
  return rowTicket(kind, row)?.label ?? PAYMENT[String(row.payload.status)] ?? raw(row.payload.status);
}

/** A payment's Amount: the card part plus the tip. */
export function paymentCents(row: MonitorRow): number {
  return cents(row, "card_cents") + cents(row, "tip_cents");
}

const LINK_LABEL: Record<LinkKind, string> = { visit: "Bill", payment: "Payment", voucher: "Voucher", credit: "Credit" };
export function linkLabel(link: MonitorLink): string {
  return `${LINK_LABEL[link.kind]} ${shortId(link.id)}`;
}

/** Where a related row lives: its page, filtered to that one row. */
function linkHref(placeId: string, link: MonitorLink): string {
  const id = encodeURIComponent(link.id);
  if (link.kind === "visit") return `${placeRoot(placeId)}/bills?id=${id}`;
  if (link.kind === "payment") return `${placeRoot(placeId)}/card-payments?id=${id}`;
  if (link.kind === "voucher") return `${placeRoot(placeId)}/vouchers?id=${id}`;
  return `${placeRoot(placeId)}/vouchers`;
}

export function customerHref(placeId: string, customer: string): string {
  return `${placeRoot(placeId)}/customers?id=${encodeURIComponent(customer)}`;
}

type GuestPage = "views" | "bills" | "vouchers" | "gifts" | "card-payments";
export function customerListHref(placeId: string, page: GuestPage, customer: string): string {
  return `${placeRoot(placeId)}/${page}?customer=${encodeURIComponent(customer)}`;
}

export function monitorHref(placeId: string, page: string): string {
  return `${placeRoot(placeId)}/${page}`;
}

/** A per-place guest key from a search param, or null. */
export function customerParam(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s && /^[0-9a-f]{32}$/.test(s) ? s : null;
}

/** A uuid from a search param, or null. */
export function uuidParam(v: string | string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s : null;
}

/** What each kind's rows are called, for "All their …". */
const NOUN: Record<MonitorKind, string> = { visits: "bills", vouchers: "vouchers", payments: "payments", gifts: "gifts" };

/** A split bill: its shares say how it was paid. */
export function isSplit(row: MonitorRow): boolean {
  return row.payload.split === true;
}

/** What a visit collected: the bill plus the tip. */
export function collectedCents(row: MonitorRow): number {
  return cents(row, "bill_cents") + cents(row, "tip_cents");
}

/** A payload amount in cents; zero when absent. */
export function cents(row: MonitorRow, key: string): number {
  return Number(row.payload[key] ?? 0);
}

/** Each kind's page, for "All their …". */
const KIND_PAGE: Record<MonitorKind, GuestPage> = { visits: "bills", vouchers: "vouchers", gifts: "gifts", payments: "card-payments" };
const LINK_PAGE: Partial<Record<LinkKind, GuestPage>> = { visit: "bills", payment: "card-payments", voucher: "vouchers" };
const LINK_ICON = { customer: "circle-user", visit: "receipt", payment: "card", voucher: "ticket", credit: "coins" } as const;

type RowAction = { label: string; icon?: (typeof LINK_ICON)[keyof typeof LINK_ICON]; href: string };

/** Where a row leads (web rowActions): the guest's card, all their rows of
 *  this kind, the related rows (three of a kind, then "+N" to that page
 *  filtered to the guest), and the other guest on a gift. */
export function rowActions(placeId: string, kind: MonitorKind, row: MonitorRow): RowAction[] {
  const a: RowAction[] = [];
  if (row.customer) {
    a.push({ label: "Customer card", icon: LINK_ICON.customer, href: customerHref(placeId, row.customer) });
    a.push({ label: `All their ${NOUN[kind]}`, href: customerListHref(placeId, KIND_PAGE[kind], row.customer) });
  }
  const byKind = new Map<LinkKind, MonitorLink[]>();
  for (const l of row.links) if (l.kind !== "credit") byKind.set(l.kind, [...(byKind.get(l.kind) ?? []), l]);
  for (const [k, links] of byKind) {
    for (const l of links.slice(0, 3)) a.push({ label: linkLabel(l), icon: LINK_ICON[k], href: linkHref(placeId, l) });
    const page = LINK_PAGE[k];
    if (links.length > 3 && page && row.customer) a.push({ label: `+${links.length - 3}`, href: customerListHref(placeId, page, row.customer) });
  }
  if (row.other_customer && row.other) a.push({ label: `${row.other}'s card`, icon: LINK_ICON.customer, href: customerHref(placeId, row.other_customer) });
  return a;
}

/** The whole count a table can say (web knownTotal, MESITA-6549): what is
 *  loaded once nothing older is left, else the server's own count when it
 *  says one that is not below what is loaded; null when neither is known. */
export function knownTotal(server: number | null | undefined, shown: number, more: boolean): number | null {
  if (!more) return shown;
  return server != null && server >= shown ? server : null;
}

/** Each Monitor kind's table title (web TABLE_TITLE). */
export const TABLE_TITLE: Record<MonitorKind, string> = {
  visits: "Bills",
  vouchers: "Vouchers",
  gifts: "Gifts",
  payments: "Card payments",
};

/** The server's whole count for a kind, from the numbers on its first,
 *  unfiltered page (web serverTotal). Card payments carry none. */
export function serverTotal(kind: MonitorKind, analytics: Record<string, unknown> | null | undefined): number | null {
  if (!analytics || kind === "payments") return null;
  const v = analytics[kind];
  return typeof v === "number" ? v : null;
}

// ── A visit's card part (web lib/monitor-status, MESITA-8065) ───────────────
// One row a visit: the bill, and what the visit did on the guest's Loyalty
// Card. The server sends it as `payload.reward` where Rewards is on.

/** `visits` is the count the card reached; null when the visit only gave the reward. */
type CardPart = { visits: number | null; visits_to_fill: number | null; story: boolean; full: boolean; given: boolean };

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

/** "4 of 7 · Story · Reward given"; "—" on a visit that did nothing on a card.
 *  Without `t` (the CSV) the words are English. */
export function cardPartText(row: MonitorRow, t?: BusinessT): string {
  const part = cardPart(row);
  if (!part) return "—";
  const total = part.visits_to_fill ?? part.visits;
  const words = [
    part.visits !== null ? (t ? t("monitor.card.count", { n: part.visits, total }) : `${part.visits} of ${total}`) : null,
    part.story ? (t ? t("monitor.card.story") : "Story") : null,
    part.given ? (t ? t("monitor.card.given") : "Reward given") : part.full ? (t ? t("monitor.card.full") : "Card full") : null,
  ].filter((w): w is string => w !== null);
  return words.join(" · ") || "—";
}

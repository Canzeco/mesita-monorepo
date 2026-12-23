import type { TicketStatus } from "@/components/status-box";
import type { Bid, BidsRead } from "@/features/pay";
import { bidCredited, bidLeftLine, bidWon } from "@/features/pay";
import { changeWaits, isOver, offerWaits, reservationStatus, timeLine, type Reservation } from "@/features/reservations";
import { moneyLabel } from "@/generated/shared/lib/money";
import { placeTz } from "@/generated/shared/lib/place-time";
import { clock, day as shortDay } from "@/lib/clock";
import i18n from "@/lib/i18n/config";
import { catalogStatus } from "@/lib/ticket-status";

import type { GiftLine, WalletLine } from "./wallet-lines";
import type { Ticket } from "./hub";
import type { PartnerPurchase } from "./partners";
import type { Refund } from "./refund";

// ONE ROW FOR EVERY TICKET (the canvas Pato approved, MESITA-6779): what it
// is (heard, not drawn: the tab already says it), the place over one fact, the
// signed amount and its one status box. Every
// list of Me › Tickets and Me › Reservations is made of these.

export type TicketKind = "visits" | "vouchers" | "bids" | "gifts" | "refunds" | "reservations" | "referrals";

export type TicketRow = {
  key: string;
  kind: TicketKind;
  /** What a screen reader hears first: "Voucher". */
  what: string;
  /** The place, or how many a bid went to. */
  title: string;
  detail: string;
  photo: string | null;
  amount: string;
  status: TicketStatus | null;
  /** When it happened, a reservation's table time; null sorts last. */
  at: string | null;
  /** Still under way: it stands under Now whatever its time. */
  open: boolean;
  /** It waits for the guest's answer. */
  asks?: boolean;
  from: Ticket | WalletLine | GiftLine | Bid | Refund | Reservation | PartnerPurchase;
};

const PROCESSING = catalogStatus("voucher", "processing").label;
const SENT = catalogStatus("gift", "sent").label;

const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");

/** Today by the phone's own calendar. */
function isToday(at: string | null, now: Date = new Date()): boolean {
  return !!at && new Date(at).toDateString() === now.toDateString();
}

/** "Today 6:40 PM", or "Dec 9" for an earlier row. Nothing on a row still under
 *  way: its status says where it stands. */
function day(at: string | null, open = false): string | null {
  if (!at || open) return null;
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return null;
  if (isToday(at)) return i18n.t("tickets.todayAt", { time: clock(d) });
  return shortDay(d);
}

export function visitTicketRows(visits: Ticket[]): TicketRow[] {
  return visits.map((v) => ({
    key: `visit-${v.id}`,
    kind: "visits",
    what: v.kind === "payment" ? i18n.t("tickets.label.payment") : i18n.t("app.label.visit"),
    title: v.place,
    // No amount yet: the headline is words ("Waiting for the bill").
    detail: join(v.kind === "payment" && i18n.t("tickets.label.payment"), v.amount ? v.line : v.headline, day(v.at, v.state.key === "in_progress")),
    photo: v.photo,
    amount: v.amount ? v.headline : "",
    status: v.state,
    at: v.at,
    open: v.state.key === "in_progress",
    from: v,
  }));
}

export function voucherTicketRows(lines: WalletLine[]): TicketRow[] {
  return lines.map((v) => ({
    key: `voucher-${v.id}`,
    kind: "vouchers",
    what: i18n.t("tickets.label.voucher"),
    title: v.place,
    detail: join(v.line, day(v.at, v.state.label === PROCESSING)),
    photo: v.photo,
    amount: v.amount,
    status: v.state,
    at: v.at,
    open: v.state.label === PROCESSING,
    from: v,
  }));
}

export function giftTicketRows(lines: GiftLine[]): TicketRow[] {
  return lines.map((g) => ({
    key: `gift-${g.id}`,
    kind: "gifts",
    what: i18n.t("app.label.gift"),
    title: g.place,
    detail: join(g.line, day(g.at, g.state.label === SENT)),
    photo: g.photo,
    amount: g.amount,
    status: g.state,
    at: g.at,
    // A gift nobody took yet.
    open: g.state.label === SENT,
    from: g,
  }));
}

/** A refund (MESITA-7131): the place, and the day it was paid, else the day
 *  the credit was locked. */
export function refundTicketRows(refunds: Refund[]): TicketRow[] {
  return refunds.map((r) => {
    const paid = r.state.key === "paid";
    return {
      key: `refund-${r.id}`,
      kind: "refunds",
      what: i18n.t("tickets.label.refund"),
      title: r.place,
      detail: join(day(r.paidAt ?? r.endedAt)),
      photo: r.photo,
      amount: r.amount,
      status: r.state,
      at: r.paidAt ?? r.endedAt,
      open: !paid,
      from: r,
    };
  });
}

/** A bid: the place that won with the credit it gives, else how many places
 *  it went to and, while it is live, its fixed bonus and the time it has
 *  left (MESITA-6543, MESITA-7662). */
export function bidTicketRows(read: BidsRead): TicketRow[] {
  const name = (id: string | null | undefined) => (id ? read.names[id]?.name : null) ?? i18n.t("bids.ticket.aPlace");
  const photo = (id: string | null | undefined) => read.places.find((p) => p.place_id === id)?.photo ?? null;
  return read.bids.map((b) => {
    const won = bidWon(b.status);
    const places = b.place_ids.length === 1 ? name(b.place_ids[0]) : i18n.t("bids.placeCount", { count: b.place_ids.length });
    const live = b.status === "live";
    return {
      key: `bid-${b.id}`,
      kind: "bids",
      what: i18n.t("tickets.label.bid"),
      title: won ? name(b.accepted_place_id) : places,
      detail: join(
        live && bidLeftLine(b, read.readAt),
        day(b.created_at, live),
      ),
      photo: photo(won ? b.accepted_place_id : b.place_ids[0]),
      amount: bidCredited(b.status) ? `+${moneyLabel(b.credit_cents, b.currency)}` : moneyLabel(b.amount_cents, b.currency),
      status: b.status ? catalogStatus("bid", b.status) : null,
      at: b.created_at,
      open: live,
      from: b,
    };
  });
}

/** A reservation: the place and its people, its time and its people, the table's day where
 *  the others put their amount (MESITA-6795). */
export function reservationTicketRows(rows: readonly Reservation[], nowMs: number): TicketRow[] {
  return rows.map((r) => {
    const status = reservationStatus(r, nowMs);
    return {
      key: `reservation-${r.id}`,
      kind: "reservations",
      what: i18n.t("tickets.label.reservation"),
      title: r.placeName ?? i18n.t("tickets.label.reservation"),
      detail: join(timeLine(r.when, r.timezone), r.party != null && i18n.t("bookings.list.people", { count: r.party })),
      photo: r.placePhoto,
      amount: shortDay(r.when, { timeZone: placeTz(r.timezone) }),
      status,
      at: r.when || null,
      open: !isOver(status.key),
      asks: !isOver(status.key) && (offerWaits(r) || changeWaits(r, nowMs)),
      from: r,
    };
  });
}

/** Where an open row stands under Now: what waits for the guest, the visit in
 *  progress, live bids, tables, then the rest. */
function rank(r: TicketRow): number {
  if (!r.open) return 5;
  if (r.asks) return 0;
  return r.kind === "visits" ? 1 : r.kind === "bids" ? 2 : r.kind === "reservations" ? 3 : 4;
}

/** What is under way first (the soonest table first), then newest first. */
export function inOrder(rows: TicketRow[]): TicketRow[] {
  const t = (r: TicketRow) => (r.at ? Date.parse(r.at) || 0 : 0);
  return [...rows].sort((a, b) => rank(a) - rank(b) || (a.open && a.kind === "reservations" && b.kind === "reservations" ? t(a) - t(b) : t(b) - t(a)));
}

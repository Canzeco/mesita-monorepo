import type { TicketStatus } from "@/components/status-box";
import type { Bid, BidsRead } from "@/features/pay";
import { wholePct } from "@/features/pay";
import { moneyLabel } from "@/generated/shared/lib/money";
import i18n from "@/lib/i18n/config";
import { guestTag } from "@/lib/i18n/date-tag";
import { catalogStatus } from "@/lib/ticket-status";

import type { GiftLine, Ticket, WalletLine } from "./hub";

// ONE ROW FOR EVERY TICKET (the canvas Pato approved, MESITA-6779): what it
// is, the place and one fact, the signed amount and its one status box. Every
// list of Me › Tickets is made of these, so All can put them in one order.

export type TicketKind = "visits" | "vouchers" | "bids" | "gifts";

export type TicketRow = {
  key: string;
  kind: TicketKind;
  title: string;
  detail: string;
  photo: string | null;
  amount: string;
  status: TicketStatus | null;
  /** When it happened; null sorts last. */
  at: string | null;
  /** Still under way: it leads the list whatever its time. */
  open: boolean;
  from: Ticket | WalletLine | GiftLine | Bid;
};

const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");

/** Today by the phone's own calendar. */
export function isToday(at: string | null, now: Date = new Date()): boolean {
  return !!at && new Date(at).toDateString() === now.toDateString();
}

/** "Dec 9" for an earlier row; nothing today, its heading says it. */
function day(at: string | null): string | null {
  if (!at || isToday(at)) return null;
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString(guestTag(), { month: "short", day: "numeric" });
}

export function visitTicketRows(visits: Ticket[]): TicketRow[] {
  return visits.map((v) => ({
    key: `visit-${v.id}`,
    kind: "visits",
    title: v.kind === "payment" ? "Payment" : "Visit",
    // No amount yet: the headline is words ("Waiting for the bill").
    detail: join(v.place, v.amount ? v.line : v.headline, day(v.at)),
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
    title: "Voucher",
    detail: join(v.place, v.line, day(v.at)),
    photo: v.photo,
    amount: v.amount,
    status: v.state,
    at: v.at,
    open: false,
    from: v,
  }));
}

export function giftTicketRows(lines: GiftLine[]): TicketRow[] {
  return lines.map((g) => ({
    key: `gift-${g.id}`,
    kind: "gifts",
    title: "Gift",
    detail: join(g.line, g.place, day(g.at)),
    photo: g.photo,
    amount: g.amount,
    status: g.state,
    at: g.at,
    open: false,
    from: g,
  }));
}

/** A bid: the place that won with the credit it gives, else how many places
 *  it went to and, while it is live, its bonus now (MESITA-6543). */
export function bidTicketRows(read: BidsRead): TicketRow[] {
  const name = (id: string | null | undefined) => (id ? read.names[id]?.name : null) ?? i18n.t("bids.ticket.aPlace");
  const photo = (id: string | null | undefined) => read.places.find((p) => p.place_id === id)?.photo ?? null;
  return read.bids.map((b) => {
    const won = b.status === "paid_bonus_pending" || b.status === "completed";
    const places = b.place_ids.length === 1 ? name(b.place_ids[0]) : i18n.t("bids.placeCount", { count: b.place_ids.length });
    const live = b.status === "live";
    return {
      key: `bid-${b.id}`,
      kind: "bids",
      title: "Bid",
      detail: join(
        won ? i18n.t("bids.accepted.title", { place: name(b.accepted_place_id) }) : places,
        live && i18n.t("bids.row.bonus", { pct: wholePct(b.bonus_bps) }),
        day(b.created_at),
      ),
      photo: photo(won ? b.accepted_place_id : b.place_ids[0]),
      amount: won ? `+${moneyLabel(b.credit_cents, b.currency)}` : moneyLabel(b.amount_cents, b.currency),
      status: b.status ? catalogStatus("bid", b.status) : null,
      at: b.created_at,
      open: live,
      from: b,
    };
  });
}

/** Newest first, what is still under way before the rest. */
export function inOrder(rows: TicketRow[]): TicketRow[] {
  const t = (r: TicketRow) => (r.at ? Date.parse(r.at) || 0 : 0);
  return [...rows].sort((a, b) => Number(b.open) - Number(a.open) || t(b) - t(a));
}

/** While older visits are unread (`cutoff`, the oldest one held), nothing
 *  older shows, so a fetched page never lands among rows already on screen. */
export function since(rows: TicketRow[], cutoff: string | null): TicketRow[] {
  if (!cutoff) return rows;
  const cut = Date.parse(cutoff);
  return rows.filter((r) => r.open || !r.at || Date.parse(r.at) >= cut);
}

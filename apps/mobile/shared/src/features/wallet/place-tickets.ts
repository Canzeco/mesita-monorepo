import type { TicketStatus } from "@/components/status-box";
import { moneyLabel } from "@/generated/shared/lib/money";
import { giftTicketStatus, ticketStatus, visitTicketStatus, voucherTicketStatus, type TicketStatusKey } from "@/generated/shared/lib/ticket-catalog";
import i18n from "@/lib/i18n/config";
import { catalogStatus, statusFrom } from "@/lib/ticket-status";

import type { GuestVisit, LoyaltyCard, WalletEntry, WalletGift, WalletRead } from "./api";
import { availableIn, entryDate, entryPath, landsIn } from "./entries";

// THIS PLACE'S TICKETS (MESITA-6292, on the Loyalty Card,
// MESITA-4279):
// Vouchers · Bids · Bills · Gifts, one row per thing done here (the bids
// come from features/pay, which this feature cannot read); Mesita Mini's card
// adds Refunds and has no Bids (MESITA-8095). The Bills tab keeps the key
// `visits`: its rows are the guest's visits and the payments beside them. A voucher carries
// its bonus; a payment that paid a visit is written on that visit (one meal,
// one ticket); a gift is the server's gift, sender to receiver. Every amount
// is the server's; this file only groups and formats.

export type PlaceTicketTab = "vouchers" | "bids" | "visits" | "gifts" | "refunds";

export type PlaceTicketRow = {
  key: string;
  /** What the row is: the place is the page's. */
  title: string;
  big: string;
  sign: "+" | "−" | null;
  line: string;
  status: TicketStatus;
  at: string;
  /** Its own page, when it has one. */
  path: string | null;
  muted?: boolean;
};

/** "Bonus lands in 2:41"; with no time yet, "available soon". */
function bonusLands(bonus: WalletEntry, now: number): string {
  return bonus.available_at && Date.parse(bonus.available_at) > now
    ? i18n.t("tickets.row.bonusIn", { time: landsIn(bonus.available_at, now) })
    : availableIn(bonus.available_at, now);
}

const BOUGHT_KINDS = new Set(["prepay", "voucher"]);
const join = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(" · ");
const newestFirst = (a: PlaceTicketRow, b: PlaceTicketRow) => b.at.localeCompare(a.at);

/** A voucher's one status: the server's
 *  `ticket_status`, else the catalog's mapper on what the lines say. */
function voucherStatus(e: WalletEntry, refunded: boolean, bonus: WalletEntry | null, now: number): TicketStatus {
  return statusFrom("voucher", e.ticket_status, () => {
    const bonusAt = bonus?.pending ? new Date(Math.max(Date.parse(bonus.available_at ?? "") || 0, now + 60_000)).toISOString() : null;
    const stored = refunded ? "refunded" : e.kind !== "bonus" && e.pending ? "open" : "paid";
    return voucherTicketStatus({ status: stored, bonus_available_at: bonusAt }, now) ?? "completed";
  });
}

/** Vouchers: each purchase with its bonus, then any bonus with no purchase.
 *  The amount is the whole credit it gives; the line says when the bonus
 *  lands, or the day, and what was paid (MESITA-6779). */
export function voucherRows(card: LoyaltyCard, now: number): PlaceTicketRow[] {
  const out: PlaceTicketRow[] = [];
  const bonuses = card.entries.filter((e) => e.kind === "bonus");
  const used = new Set<WalletEntry>();
  card.entries.forEach((e, i) => {
    if (!BOUGHT_KINDS.has(e.kind)) return;
    // Its bonus: by purchase when both carry one, else the same instant.
    const bonus = bonuses.find((x) => !used.has(x) && (e.purchase_id && x.purchase_id ? x.purchase_id === e.purchase_id : x.at === e.at)) ?? null;
    if (bonus) used.add(bonus);
    const refunded = !!e.purchase_id && card.entries.some((x) => x.kind === "reversal" && !x.payment_id && x.purchase_id === e.purchase_id);
    out.push({
      key: `b-${e.at}-${i}`,
      title: i18n.t("pay.label.voucher"),
      big: moneyLabel(e.amount_cents + (bonus && !refunded ? bonus.amount_cents : 0), card.currency),
      sign: refunded ? null : "+",
      line: join(
        bonus?.pending && !refunded ? bonusLands(bonus, now) : entryDate(e.at),
        i18n.t("tickets.row.paid", { amount: moneyLabel(e.amount_cents, card.currency) }),
      ),
      status: voucherStatus(e, refunded, bonus, now),
      at: e.at,
      path: entryPath(card.placeId, e),
    });
  });
  bonuses.forEach((e, i) => {
    if (used.has(e)) return;
    out.push({
      key: `bo-${e.at}-${i}`,
      title: i18n.t("pay.label.bonus"),
      big: moneyLabel(e.amount_cents, card.currency),
      sign: "+",
      line: e.pending ? availableIn(e.available_at, now) : entryDate(e.at),
      status: voucherStatus(e, false, e, now),
      at: e.at,
      path: entryPath(card.placeId, e),
    });
  });
  return out.sort(newestFirst);
}

/** Visits: this place's visits, then each payment that paid none.
 *  `cutoff`: while older visits are unread, no payment older
 *  than the oldest visit held shows. */
export function visitRows(card: LoyaltyCard, visits: GuestVisit[], cutoff: number | null): PlaceTicketRow[] {
  const out: PlaceTicketRow[] = visits.map((v) => {
    const status = statusFrom("visit", v.ticket_status, () => visitTicketStatus({ status: v.state ?? "" }) ?? "in_progress");
    const open = status.key === "in_progress";
    const at = v.paid_at ?? v.created_at;
    return {
      key: `v-${v.tab_id}`,
      title: i18n.t("app.label.visit"),
      big: v.bill_cents != null ? moneyLabel(v.bill_cents + (v.tip_cents ?? 0), v.currency) : i18n.t("tickets.row.waitingBill"),
      sign: null,
      line: entryDate(at),
      status,
      at,
      // An open bill is the live pay screen; a paid one its summary.
      path: open ? `/pay/code?billId=${encodeURIComponent(v.tab_id)}` : `/tickets/visit?id=${encodeURIComponent(v.tab_id)}`,
    };
  });
  const onVisits = new Set(visits.flatMap((v) => v.part_payment_ids));
  const byPayment = new Map<string, WalletEntry[]>();
  const loose: WalletEntry[][] = [];
  for (const e of card.entries) {
    if (e.payment_id && (e.kind === "spend" || e.kind === "reversal" || e.kind === "refund")) {
      byPayment.set(e.payment_id, [...(byPayment.get(e.payment_id) ?? []), e]);
    } else if (e.kind === "spend") loose.push([e]);
  }
  const payment = (id: string | null, g: WalletEntry[], i: number): PlaceTicketRow => {
    const spent = Math.abs(g.filter((e) => e.kind === "spend").reduce((n, e) => n + e.amount_cents, 0));
    const at = g.map((e) => e.at).sort()[0] ?? "";
    return {
      key: id ? `p-${id}` : `p-${at}-${i}`,
      title: i18n.t("pay.label.payment"),
      big: spent > 0 ? moneyLabel(spent, card.currency) : i18n.t("pay.strip.payment"),
      sign: spent > 0 ? "−" : null,
      line: join(spent > 0 && i18n.t("app.label.credits"), g.some((e) => e.pending) && i18n.t("tickets.row.pending"), entryDate(at)),
      status: catalogStatus("visit", "completed"),
      at,
      path: id ? `/tickets/receipt?id=${encodeURIComponent(id)}` : null,
    };
  };
  const payments = [...[...byPayment].filter(([id]) => !onVisits.has(id)).map(([id, g], i) => payment(id, g, i)), ...loose.map((g, i) => payment(null, g, i))];
  out.push(...payments.filter((r) => cutoff === null || !r.at || Date.parse(r.at) >= cutoff));
  return out.sort(newestFirst);
}

function giftTitle(g: WalletGift): string {
  const sender = g.sender ?? { name: i18n.t("tickets.gift.someone"), you: false };
  if (!sender.you) return i18n.t("tickets.gift.giftFrom", { name: sender.name || i18n.t("tickets.gift.someone") });
  if (g.status === "open") return i18n.t("pay.send.waitingFriend");
  if (g.status === "claimed" && g.recipient) return i18n.t("tickets.gift.giftTo", { name: g.recipient.name || i18n.t("tickets.gift.aFriend") });
  return i18n.t("tickets.gift.giftSent");
}

/** Gifts: waiting ones first, then the rest, each in the read's order
 *  (newest first); a row opens its gift ticket. */
export function giftRows(gifts: WalletGift[]): PlaceTicketRow[] {
  const ordered = [...gifts.filter((g) => g.status === "open"), ...gifts.filter((g) => g.status !== "open")];
  return ordered.map((g) => {
    const moved = g.claimed_at ?? g.taken_back_at ?? g.created_at;
    const sign = g.status !== "claimed" ? null : g.sender?.you ? "−" : g.recipient?.you ? "+" : null;
    return {
      key: `g-${g.gift_id}`,
      title: giftTitle(g),
      big: moneyLabel(g.amount_cents, g.currency),
      sign,
      line: entryDate(moved),
      status: statusFrom("gift", g.ticket_status, () => giftTicketStatus({ status: g.status }) ?? "sent"),
      at: moved,
      path: `/tickets/gift?id=${encodeURIComponent(g.gift_id)}`,
      muted: g.status === "taken_back",
    };
  });
}

/** Refunds (MESITA-7131, on Mini's card since MESITA-8095): what Mesita owes
 *  the guest for credit locked at this place, newest first; a row opens its
 *  Refund ticket. A status this app does not know yet draws no row. */
export function refundRows(refunds: WalletRead["refunds"], placeId: string): PlaceTicketRow[] {
  return refunds
    .flatMap((r): PlaceTicketRow[] => {
      if (r.place_id !== placeId || !ticketStatus("refund", r.ticket_status)) return [];
      const at = r.paid_at ?? r.ended_at;
      return [{
        key: `r-${r.refund_id}`,
        title: i18n.t("tickets.label.refund"),
        big: moneyLabel(r.amount_cents, r.currency),
        sign: null,
        line: entryDate(at),
        status: catalogStatus("refund", r.ticket_status as TicketStatusKey<"refund">),
        at,
        path: `/tickets/refund?id=${encodeURIComponent(r.refund_id)}`,
      }];
    })
    .sort(newestFirst);
}

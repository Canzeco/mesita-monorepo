import type { TicketEvent } from "@/components/happened";
import type { WalletRead } from "@/features/wallet";
import { moneyLabel } from "@/generated/shared/lib/money";
import { ticketStatus, type TicketStatusKey } from "@/generated/shared/lib/ticket-catalog";
import { day, moment } from "@/lib/clock";
import i18n from "@/lib/i18n/config";
import { catalogStatus, type CatalogTicketStatus } from "@/lib/ticket-status";

// THE REFUND TICKET (MESITA-7131): what Mesita owes a guest because the
// Commerce account of a place ended with their credit in it. The restaurant
// pays Mesita, then Mesita pays the guest's bank account. Where it stands is
// the server's `ticket_status`; nothing here works it out. No date is said
// before the restaurant paid.

export type Refund = {
  id: string;
  placeId: string;
  place: string;
  photo: string | null;
  /** "MX$220". */
  amount: string;
  state: CatalogTicketStatus<"refund">;
  testMode: boolean;
  endedAt: string;
  notRecoveredAt: string | null;
  placePaidAt: string | null;
  availableOn: string | null;
  /** The last payment did not reach their bank account. */
  bounced: boolean;
  sentAt: string | null;
  paidAt: string | null;
};

/** The guest's refunds, from the one wallet read, newest first. */
export function refundTickets(answer: Pick<WalletRead, "refunds" | "test_mode">): Refund[] {
  return answer.refunds.flatMap((r) => {
    // A status this app does not know yet: no ticket rather than a wrong one.
    if (!ticketStatus("refund", r.ticket_status)) return [];
    return [{
      id: r.refund_id,
      placeId: r.place_id,
      place: r.place?.name ?? i18n.t("pay.code.aPlace"),
      photo: r.place?.photo ?? null,
      amount: moneyLabel(r.amount_cents, r.currency),
      state: catalogStatus("refund", r.ticket_status as TicketStatusKey<"refund">),
      testMode: answer.test_mode,
      endedAt: r.ended_at,
      notRecoveredAt: r.not_recovered_at ?? null,
      placePaidAt: r.place_paid_at ?? null,
      availableOn: r.available_on ?? null,
      bounced: r.bounced,
      sentAt: r.sent_at ?? null,
      paidAt: r.paid_at ?? null,
    }];
  });
}

export type RefundView = {
  lines: string[];
  events: TicketEvent[];
  /** The bank account card shows: the money has not left yet, and may come. */
  bank: boolean;
};

/** What the ticket says. `open`: bank payouts are open; null until read. */
export function refundView(r: Refund, open: boolean | null, now: number = Date.now()): RefundView {
  const t = i18n.t.bind(i18n);
  const state = r.state.key;
  // MESITA-7180: Mesita could not recover the money and does not pay it.
  const lost = state === "not_recovered";
  const sent = state === "on_its_way" || state === "paid";
  const line: Record<TicketStatusKey<"refund">, string> = {
    waiting: t("tickets.refund.waiting"),
    not_recovered: t("tickets.refund.notRecovered"),
    clearing: r.availableOn ? t("tickets.refund.clearing", { date: day(r.availableOn) }) : t("tickets.refund.clearingNoDate"),
    needs_bank: t(r.bounced ? "tickets.refund.bounced" : "tickets.refund.needsBank"),
    ready: t("tickets.refund.ready"),
    on_its_way: t("tickets.refund.onItsWay"),
    paid: t("tickets.refund.paid"),
    problem: t("tickets.refund.problem"),
  };
  // Nothing to promise before they open; the server asks for no bank account
  // then either.
  const kept = open === false && state === "ready";
  return {
    lines: [kept ? t("tickets.refund.kept") : line[state]],
    events: [
      { what: t("tickets.refund.lockedAt"), when: moment(r.endedAt, now) },
      lost
        ? { what: t("tickets.refund.notRecoveredAt"), when: moment(r.notRecoveredAt, now) }
        : state === "waiting"
        ? { what: t("tickets.refund.placePays"), state: "next" }
        : { what: t("tickets.refund.placePaid"), when: moment(r.placePaidAt, now) },
      ...(sent ? [{ what: t("tickets.refund.weSent"), when: moment(r.sentAt, now) }] : []),
      ...(lost
        ? []
        : state === "paid"
        ? [{ what: t("tickets.refund.paidAt"), when: moment(r.paidAt, now) }]
        : [{ what: t(sent ? "tickets.refund.arrives" : "tickets.refund.wePay"), state: "next" as const }]),
    ],
    bank: !sent && !lost && state !== "problem",
  };
}

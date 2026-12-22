import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Happened, type TicketEvent } from "@/components/happened";
import { Skeleton } from "@/components/skeleton";
import type { FootButton } from "@/components/task-foot";
import { TicketCard, type TicketFact } from "@/components/ticket-card";
import { TicketPage } from "@/components/ticket-page";
import { moneyLabel } from "@/generated/shared/lib/money";
import { clock, moment } from "@/lib/clock";
import { useErrorCopy } from "@/lib/error-copy";
import { useCapabilities } from "@/features/auth";
import { useT } from "@/lib/i18n/useT";
import { catalogStatus } from "@/lib/ticket-status";
import { toast } from "@/lib/toast";
import { ticketProgress } from "@/lib/ticket-progress";

import { BIDS_KEY, bidBonus, bidCredited, bidWon, cancelBid, cancelRefusal, clockLabel, secondsLeftAt, wholePct, type Bid, type BidsRead, type BidStatus } from "../bids";
import { cardDots } from "../method";
import { useBids, useNow, useSavedCards } from "../use-bids";

export type BidTicketDoors = {
  onBack: () => void;
  onReserve: (placeId: string) => void;
  onPayBill: (placeId: string) => void;
  /** The bid screen: a live bid, or a new one. */
  onBid: () => void;
  /** A new bid with this one's amount and places (MESITA-6770). */
  onAgain: (bidId: string) => void;
  onCards: () => void;
  onHelp: () => void;
};

/** THE BID TICKET (MESITA-6543, the Pay canvas, MESITA-6794), Tickets › Bids'
 *  row opened: the one header with its steps, the ticket, what happened and
 *  the next thing to do. The words of the status are the ticket catalog's. */
export function BidTicketScreen({ bidId, ...doors }: { bidId: string } & BidTicketDoors) {
  const t = useT();
  const { query } = useBids();
  const copy = useErrorCopy(query.error);
  const read = query.data ?? null;
  const bid = read?.bids.find((b) => b.id === bidId) ?? null;
  // A status this build does not know is never drawn as another one.
  if (read && bid?.status) return <Ticket bid={bid} status={bid.status} read={read} {...doors} />;
  return (
    <TicketPage title={t("pay.label.bid")} onBack={doors.onBack} whole>
      {query.isPending ? (
        <Skeleton style={{ flex: 1 }} />
      ) : query.isError ? (
        <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />
      ) : (
        <EmptyState icon="gavel" title={t(bid ? "bids.loadFailed" : "bids.ticket.notFound")} action={{ label: t("tickets.backToTickets"), onPress: doors.onBack }} />
      )}
    </TicketPage>
  );
}

function Ticket({ bid, status, read, onBack, onReserve, onPayBill, onBid, onAgain, onCards, onHelp }: { bid: Bid; status: BidStatus; read: BidsRead } & BidTicketDoors) {
  const t = useT();
  const { reservations: reservationsOn, payments: paymentsOn } = useCapabilities();
  const client = useQueryClient();
  const state = catalogStatus("bid", status);
  const live = status === "live";
  const won = bidWon(status);
  const now = useNow(live);
  const m = (cents: number) => moneyLabel(cents, bid.currency);
  const at = (iso: string | null | undefined) => moment(iso);
  const aPlace = t("bids.ticket.aPlace");
  const winner = bidPlaceLabel(read, bid.accepted_place_id, aPlace);
  const winnerId = bid.accepted_place_id ?? null;
  // The bonus is the server's, fixed (MESITA-7662): only the time left ticks.
  const bps = bid.bonus_bps;
  const bonus = won ? bid.bonus_cents : bidBonus(bid);
  const landed = status === "completed";
  // Refunded took the credit back: no row says it is still the guest's.
  const holds = won && status !== "refunded";
  // The card the bid charges, named only while it is still saved.
  const cards = useSavedCards(!!bid.card_pm_id);
  const card = cards.data?.cards.find((c) => c.id === bid.card_pm_id) ?? null;

  const cancel = useMutation({
    mutationFn: () => cancelBid(bid.id),
    onSuccess: () => toast(t("bids.live.cancelled")),
    onError: (err) => toast(t(cancelRefusal(err))),
    onSettled: () => void client.invalidateQueries({ queryKey: BIDS_KEY }),
  });
  const askCancel = () =>
    Alert.alert(t("bids.live.cancelAsk"), t("bids.live.cancelBody"), [
      { text: t("bids.live.keep"), style: "cancel" },
      { text: t("bids.live.cancel"), style: "destructive", onPress: () => cancel.mutate() },
    ]);

  const lines: Record<BidStatus, string[]> = {
    live: [
      t("tickets.look.bidLive", { pct: wholePct(bps), time: clockLabel(Math.floor(secondsLeftAt(bid, read.readAt, Math.max(now, read.readAt)))) }),
      t(bid.accepting ? "bids.live.accepting" : "bids.firstGets"),
    ],
    paid_bonus_pending: [
      t("tickets.look.acceptedSpend", { place: winner }),
      ...(bonus > 0 && bid.bonus_available_at ? [t("tickets.look.moreAt", { amount: m(bonus), time: clock(bid.bonus_available_at) })] : []),
    ],
    completed: [t("tickets.look.allReadyAt", { place: winner })],
    expired: [t("tickets.look.bidExpired")],
    cancelled: [t("tickets.look.bidCancelled")],
    failed: [t("tickets.look.bidDeclined")],
    refunded: [t("tickets.look.refundedLine")],
    disputed: [t("tickets.look.disputedLine")],
  };

  const names = bid.place_ids.map((id) => bidPlaceLabel(read, id, aPlace)).join(", ");
  const sentTo: TicketFact = {
    label: t("tickets.look.sentTo"),
    value: t("bids.placeCount", { count: bid.place_ids.length }),
    onPress: () => Alert.alert(t("tickets.look.sentTo"), names),
  };
  const byCard: TicketFact[] = card ? [{ label: t("tickets.visit.partCard"), value: cardDots(card) }] : [];
  const facts: TicketFact[] = live
    ? [{ label: t("pay.bill.youPay"), value: t("tickets.look.onlyIf", { amount: m(bid.amount_cents) }) }, sentTo, ...byCard]
    : holds
      ? [
          { label: t("tickets.visit.youPaid"), value: m(bid.amount_cents) },
          { label: t("tickets.look.bonusPct", { pct: wholePct(bps) }), value: m(bonus) },
          { label: t("tickets.look.yourCredits"), value: m(bid.amount_cents + bonus), strong: true },
        ]
      : won
        ? [{ label: t("tickets.look.toCard"), value: m(bid.amount_cents) }, { label: t("tickets.look.creditsRemoved"), value: m(bid.amount_cents + bonus) }, ...byCard]
        : [{ label: t("tickets.visit.youPaid"), value: m(0), strong: true }, ...(status === "failed" ? byCard : [sentTo])];

  const buttons: FootButton[] = live
    ? [
        // MESITA-7724: Payments off, no button here starts a payment; Cancel stays.
        ...(paymentsOn ? [{ label: t("tickets.look.openLive"), onPress: onBid }] : []),
        ...(bid.accepting ? [] : [{ label: t("bids.live.cancel"), kind: "line" as const, busy: cancel.isPending, onPress: askCancel }]),
      ]
    : bidCredited(status) && winnerId
      ? [
          // MESITA-7700: no Reserve while Reservations is off.
          ...(reservationsOn ? [{ label: t("bids.ticket.reserve"), onPress: () => onReserve(winnerId) }] : []),
          ...(paymentsOn ? [{ label: t("pay.payBill"), kind: "line" as const, onPress: () => onPayBill(winnerId) }] : []),
        ]
      : status === "disputed"
        ? [{ label: t("tickets.look.getHelp"), kind: "line", onPress: onHelp }]
        : !paymentsOn
          ? []
          : [
            // Seeded with this one's amount and places, but for a refunded bid.
            { label: t("bids.ended.again"), onPress: status === "refunded" ? onBid : () => onAgain(bid.id) },
            ...(status === "failed" ? [{ label: t("bids.card.title"), kind: "line" as const, onPress: onCards }] : []),
          ];

  return (
    <TicketPage title={t("pay.label.bid")} progress={ticketProgress("bid", status)} line={won ? winner : t("tickets.look.sentToPlaces", { count: bid.place_ids.length })} onBack={onBack} buttons={buttons}>
      <TicketCard status={state} big={m(landed ? bid.amount_cents + bonus : bid.amount_cents)} lines={lines[status]} facts={facts} />
      <Happened title={t("tickets.look.happened")} events={events()} />
    </TicketPage>
  );

  function events(): TicketEvent[] {
    const sent: TicketEvent = { what: t("tickets.look.sentIt"), when: at(bid.created_at) };
    if (live) {
      const hours = read.rules.bonus_after_sec / 3600;
      return [
        sent,
        { what: t("tickets.look.placeAccepts"), when: t("tickets.look.waiting"), state: "next" },
        { what: t("tickets.look.bonusReady"), when: Number.isInteger(hours) && hours > 0 ? t("tickets.look.hoursAfter", { count: hours }) : null, state: "next" },
      ];
    }
    if (status === "expired") return [sent, { what: t("tickets.look.timeRanOut"), when: at(bid.expires_at) }];
    if (status === "cancelled") return [sent, { what: t("tickets.look.youCancelled") }];
    if (status === "failed") return [sent, { what: t("tickets.look.placeAccepted"), when: at(bid.accepted_at) }, { what: t("tickets.look.cardDeclined"), state: "bad" }];
    return [
      sent,
      { what: t("bids.accepted.title", { place: winner }), when: at(bid.accepted_at) },
      { what: card ? t("tickets.look.paidWith", { card: cardDots(card) }) : t("tickets.visit.youPaid"), when: at(bid.accepted_at) },
      ...(status === "refunded"
        ? [{ what: state.label }]
        : status === "disputed"
          ? [
              { what: t("tickets.look.disputeOpened"), state: "bad" as const },
              { what: t("tickets.look.bankDecides"), when: t("tickets.look.waiting"), state: "next" as const },
            ]
          : [{ what: t("tickets.look.bonusReady"), when: at(bid.bonus_available_at), state: landed ? ("done" as const) : ("next" as const) }]),
    ];
  }
}

/** A place's name as the bid screens say it. */
function bidPlaceLabel(read: BidsRead, id: string | null | undefined, fallback: string): string {
  return (id ? read.names[id]?.name : null) ?? read.places.find((p) => p.place_id === id)?.name ?? fallback;
}

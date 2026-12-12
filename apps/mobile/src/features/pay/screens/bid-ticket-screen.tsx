import { Fragment } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { clockTime, moneyLabel } from "@/generated/shared/lib/money";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { catalogStatus } from "@/lib/ticket-status";
import { colors, pressedStyle, radius, space } from "@/theme";

import { bidCredited, bidWon, bonusBpsAt, bonusCentsAt, pctLabel, type Bid, type BidsRead } from "../bids";
import { useBids, useNow } from "../use-bids";
import { Lines } from "./bid-screen";

/** THE BID TICKET (Pato's mockup, 2026-12-09, MESITA-6543), Tickets › Bids'
 *  row opened: its one status box, the place, what was paid, the bonus and
 *  the credit, a timeline (sent → accepted → paid → bonus lands), and
 *  Reserve a table at the place that won it. The words of the status are
 *  the ticket catalog's (bid). An expired or failed bid offers Send it
 *  again: Send a bid with its amount and places (MESITA-6770). */
export function BidTicketScreen({ bidId, onReserve, onAgain }: { bidId: string; onReserve: (placeId: string) => void; onAgain: (bidId: string) => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { query } = useBids();
  const copy = useErrorCopy(query.error);
  const live = query.data?.bids.find((b) => b.id === bidId)?.status === "live";
  const now = useNow(live);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const read = query.data;
  const bid = read?.bids.find((b) => b.id === bidId) ?? null;
  if (!read || !bid) {
    return (
      <View style={[styles.fill, styles.center]}>
        <Text role="body" tone="muted">{t("bids.ticket.notFound")}</Text>
      </View>
    );
  }
  const won = bidWon(bid.status);
  // MESITA-6766: a refunded or disputed bid was won; one line says what
  // happened to the money, the status box the catalog's word.
  const note = bid.status === "refunded" ? t("bids.ended.refundedLine") : bid.status === "disputed" ? t("bids.ended.disputedLine") : null;
  const place = won ? bidPlaceLabel(read, bid.accepted_place_id, t("bids.ticket.aPlace")) : bid.place_ids.map((id) => bidPlaceLabel(read, id, t("bids.ticket.aPlace"))).join(", ");
  const bps = bonusBpsAt(bid, read.readAt, Math.max(now, read.readAt));
  const bonus = won ? bid.bonus_cents : bonusCentsAt(bid.amount_cents, bps);
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.titleRow}>
          <Text role="title" style={styles.grow}>{moneyLabel(bid.amount_cents, bid.currency)}</Text>
          {bid.status ? <StatusBox status={catalogStatus("bid", bid.status)} /> : null}
        </View>
        {note ? (
          <View style={styles.card}>
            <Text role="body">{note}</Text>
          </View>
        ) : null}
        <Lines
          rows={[
            { label: t("bids.ticket.place"), value: place },
            { label: t("bids.ticket.paid"), value: won ? moneyLabel(bid.amount_cents, bid.currency) : "—" },
            { label: t("bids.ticket.bonus"), value: `${pctLabel(won ? bid.bonus_bps : bps)} · ${moneyLabel(bonus, bid.currency)}` },
            { label: t("bids.ticket.credit"), value: moneyLabel(bid.amount_cents + bonus, bid.currency) },
          ]}
        />
        <View style={styles.card}>
          <Text role="strong">{t("bids.ticket.timeline")}</Text>
          {timeline(bid, t).map((step, i, all) => (
            <Fragment key={step.label}>
              <View style={styles.step}>
                <View style={styles.rail}>
                  <View style={[styles.dot, step.done ? styles.dotOn : null]} />
                  {i < all.length - 1 ? <View style={[styles.bar, step.done && all[i + 1].done ? styles.barOn : null]} /> : null}
                </View>
                <View style={styles.stepWords}>
                  <Text role="label" tone={step.done ? "ink" : "muted"}>{step.label}</Text>
                  {step.at ? <Text role="small" tone="muted">{clockTime(step.at)}</Text> : null}
                </View>
              </View>
            </Fragment>
          ))}
        </View>
      </ScrollView>
      {bidCredited(bid.status) && bid.accepted_place_id ? (
        <View style={[styles.foot, { paddingBottom: insets.bottom + space.sm }]}>
          <Pressable accessibilityRole="button" onPress={() => onReserve(bid.accepted_place_id as string)} style={({ pressed }) => [styles.reserve, pressed && pressedStyle]}>
            <Text role="strong" tone="onInk">{t("bids.ticket.reserve")}</Text>
          </Pressable>
        </View>
      ) : bid.status === "expired" || bid.status === "failed" ? (
        <View style={[styles.foot, { paddingBottom: insets.bottom + space.sm }]}>
          <Pressable accessibilityRole="button" onPress={() => onAgain(bid.id)} style={({ pressed }) => [styles.reserve, styles.again, pressed && pressedStyle]}>
            <Text role="strong" tone="onBid">{t("bids.ended.sendAgain")}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/** A place's name as the bid screens say it. */
export function bidPlaceLabel(read: BidsRead, id: string | null | undefined, fallback: string): string {
  return (id ? read.names[id]?.name : null) ?? read.places.find((p) => p.place_id === id)?.name ?? fallback;
}

/** Sent → accepted → paid → bonus lands; a bid that ended without a place
 *  ends at its status. */
function timeline(bid: Bid, t: (key: string) => string): { label: string; at: string | null; done: boolean }[] {
  const won = bidWon(bid.status);
  const sent = { label: t("bids.ticket.sent"), at: bid.created_at, done: true };
  if (bid.status === "expired" || bid.status === "cancelled" || bid.status === "failed") {
    return [sent, { label: catalogStatus("bid", bid.status).label, at: null, done: true }];
  }
  if (bid.status === "refunded" || bid.status === "disputed") {
    // Won, then the money went back or the bank disputes it: no bonus step.
    return [
      sent,
      { label: t("bids.ticket.accepted"), at: bid.accepted_at ?? null, done: true },
      { label: t("bids.ticket.charged"), at: bid.accepted_at ?? null, done: true },
      { label: catalogStatus("bid", bid.status).label, at: null, done: true },
    ];
  }
  return [
    sent,
    { label: t("bids.ticket.accepted"), at: won ? (bid.accepted_at ?? null) : null, done: won },
    { label: t("bids.ticket.charged"), at: won ? (bid.accepted_at ?? null) : null, done: won },
    { label: t("bids.ticket.bonusLands"), at: won ? (bid.bonus_available_at ?? null) : null, done: bid.status === "completed" },
  ];
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  center: { alignItems: "center", justifyContent: "center" },
  body: { padding: space.lg, gap: space.md },
  grow: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm },
  step: { flexDirection: "row", gap: space.md, minHeight: 44 },
  rail: { width: 14, alignItems: "center" },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.paper, marginTop: 2 },
  dotOn: { backgroundColor: colors.bid, borderColor: colors.bid },
  bar: { flex: 1, width: 2, backgroundColor: colors.border },
  barOn: { backgroundColor: colors.bid },
  stepWords: { flex: 1, gap: 2, paddingBottom: space.sm },
  foot: { paddingHorizontal: space.lg, paddingTop: space.sm, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  reserve: { height: 52, borderRadius: radius.xl, alignItems: "center", justifyContent: "center", backgroundColor: colors.reserve },
  again: { backgroundColor: colors.bid },
});

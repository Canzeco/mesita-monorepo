import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { IconName } from "@/components/icon";
import { PageTabs, segmented } from "@/components/page-tabs";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import i18n from "@/lib/i18n/config";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { listVisits, type LoyaltyCard, type WalletGift } from "../api";
import { giftRows, visitRows, voucherRows, type PlaceTicketRow, type PlaceTicketTab } from "../place-tickets";

// The tab keeps the key `visits`; it reads Bills (Pato, 2026-12-27: "es más
// preciso bills", one visit can hold two). Each wears Me › Tickets' icon.
const TABS: { kind: PlaceTicketTab; label: string; icon: IconName }[] = [
  { kind: "vouchers", get label() { return i18n.t("pay.label.vouchers"); }, icon: "percent" },
  { kind: "bids", get label() { return i18n.t("pay.label.bids"); }, icon: "gavel" },
  { kind: "visits", get label() { return i18n.t("pay.label.visits"); }, icon: "receipt" },
  { kind: "gifts", get label() { return i18n.t("pay.label.gifts"); }, icon: "gift" },
  { kind: "refunds", get label() { return i18n.t("tickets.label.refunds"); }, icon: "rotate-ccw" },
];

/** THIS PLACE'S TICKETS (MESITA-6292,
 *  MESITA-4279): Me › Tickets' lists filtered to this place, Vouchers
 *  first; Bids only while the flag is on. Bills reads consumer-visits-list
 *  (newest 50, Load more for the next 50, MESITA-4595) and keeps this
 *  place's; Bids come from the route; the rest is the wallet.
 *
 *  `refunds` (MESITA-8095) is Mesita Mini's card: Vouchers · Bills · Gifts ·
 *  Refunds as Me › Tickets' own tabs (PageTabs), with no heading over them
 *  (Pato, 2026-12-28: the word "Tickets" there is redundant) and no panel. */
export function Tickets({ card, bids, gifts, refunds, now, go }: { card: LoyaltyCard; bids: PlaceTicketRow[] | null; gifts: WalletGift[]; /** Mini's card: this place's refunds, and the look above. */ refunds?: PlaceTicketRow[]; now: number; go: (path: string) => void }) {
  const t = useT();
  const [kind, setKind] = useState<PlaceTicketTab>("vouchers");
  const visits = useInfiniteQuery({
    queryKey: ["visits-list"],
    queryFn: ({ pageParam, signal }) => listVisits(pageParam, signal),
    initialPageParam: null as string | null,
    // The next page: the visits before the oldest one held.
    getNextPageParam: (last) => {
      if (!last.truncated || last.visits.length === 0) return undefined;
      return last.visits.reduce((min, v) => (v.created_at < min ? v.created_at : min), last.visits[0].created_at);
    },
  });
  const all = visits.data?.pages.flatMap((p) => p.visits) ?? [];
  const more = visits.hasNextPage;
  // While older visits are unread, no payment older than the oldest held shows.
  const cutoff = more && all.length > 0 ? Math.min(...all.map((v) => Date.parse(v.created_at))) : null;
  const mine = all.filter((v) => v.place?.id === card.placeId);

  let rows: PlaceTicketRow[] | null;
  if (kind === "vouchers") rows = voucherRows(card, now);
  else if (kind === "gifts") rows = giftRows(gifts);
  else if (kind === "bids") rows = bids ?? [];
  else if (kind === "refunds") rows = refunds ?? [];
  else rows = visits.data ? visitRows(card, mine, cutoff) : null;

  const tabs = TABS.filter((tab) => (tab.kind === "bids" ? bids !== null : tab.kind === "refunds" ? refunds !== undefined : true));
  return (
    <View style={refunds ? undefined : styles.panel}>
      {refunds ? (
        <PageTabs tabs={tabs.map((tab) => ({ id: tab.kind, label: tab.label, icon: tab.icon }))} on={kind} onPick={setKind} label={t("app.label.tickets")} />
      ) : (
        <>
          <Text role="payTitle" accessibilityRole="header">{t("app.label.tickets")}</Text>
          <View style={segmented.track} accessibilityRole="tablist">
            {tabs.map((tab) => (
              <Pressable
                key={tab.kind}
                accessibilityRole="tab"
                accessibilityState={{ selected: kind === tab.kind }}
                onPress={() => setKind(tab.kind)}
                style={({ pressed }) => [segmented.segment, styles.tab, kind === tab.kind && segmented.lit, pressed && segmented.pressed]}
              >
                <Text role="chip" numberOfLines={1} adjustsFontSizeToFit>{tab.label}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
      <View style={refunds ? styles.bare : styles.rows}>
      {kind === "visits" && visits.isError && !visits.data ? (
        <View style={styles.failed}>
          <Text role="small" tone="muted">{t("pay.checkConnection")}</Text>
          <Pressable accessibilityRole="button" onPress={() => void visits.refetch()} style={styles.more}>
            <Text role="label">{t("pay.checkoutRetry")}</Text>
          </Pressable>
        </View>
      ) : rows === null ? (
        <Skeleton style={styles.rowsBone} />
      ) : rows.length === 0 ? (
        <Text role="small" tone="muted">{kind === "refunds" ? t("tickets.empty.refundsHere") : t(`tickets.empty.${kind}`)}</Text>
      ) : (
        rows.map((row, i) => <TicketRow key={row.key} row={row} go={go} first={refunds !== undefined && i === 0} />)
      )}
      {kind === "visits" && more ? (
        <Pressable accessibilityRole="button" disabled={visits.isFetchingNextPage} onPress={() => void visits.fetchNextPage()} style={styles.more}>
          <Text role="label">{t(visits.isFetchingNextPage ? "tickets.loadingMore" : "tickets.loadMore")}</Text>
        </Pressable>
      ) : null}
      {kind === "visits" && visits.isFetchNextPageError ? <Text role="small" tone="danger">{t("tickets.loadMoreFailed")}</Text> : null}
      </View>
    </View>
  );
}

function TicketRow({ row, go, first }: { row: PlaceTicketRow; go: (path: string) => void; /** Under the tabs' own rule: it draws none. */ first: boolean }) {
  const to = row.path;
  // The row's line says its state unless all went well or it is under way
  // (a bonus on its clock, a visit still open: the line or amount says it).
  const state = row.status.tone === "green" || row.status.tone === "blue" ? null : row.status.label;
  return (
    <Pressable
      accessibilityRole={to ? "link" : undefined}
      accessibilityLabel={`${row.title}, ${row.sign ?? ""}${row.big}, ${row.status.label}`}
      disabled={!to}
      onPress={() => to && go(to)}
      style={({ pressed }) => [styles.row, first && styles.noRule, pressed && pressedStyle]}
    >
      <View style={styles.flex}>
        <Text role="strong" tone={row.muted ? "muted" : "ink"} numberOfLines={1}>{row.title}</Text>
        <Text role="small" tone="muted" style={styles.digits}>{[row.line, state].filter(Boolean).join(" · ")}</Text>
      </View>
      <Text role="payLine" tone={row.muted ? "muted" : "ink"}>{`${row.sign ?? ""}${row.big}`}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  digits: { fontVariant: ["tabular-nums"] },
  // The system's SectionCard on the grey page: 22 corner, 20 in, no border.
  panel: { backgroundColor: colors.paper, borderRadius: radius.panel, padding: space.card, gap: space.sm },
  rows: { gap: space.sm },
  // Mini's card: the rows on the page itself, under the tabs.
  bare: { gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.sm },
  noRule: { borderTopWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, paddingVertical: space.xs, borderTopWidth: 1, borderTopColor: colors.hairline },
  // The system's SegmentedControl (page-tabs.tsx's parts): the segments share the track.
  tab: { flex: 1, flexBasis: 0, paddingHorizontal: space.xs },
  more: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: space.md },
  failed: { gap: space.xs },
  rowsBone: { height: 112, borderRadius: radius.xl },
});

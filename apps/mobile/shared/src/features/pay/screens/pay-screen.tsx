import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Icon } from "@/components/icon";
import { MiniHeader } from "@/components/mini-header";
import { Text } from "@/components/text";
import { nextLanding, SETTLING_READ_MS, walletQuery } from "@/features/wallet";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space, weight } from "@/theme";

import { openBillQuery, payWalletFrom } from "../api";
import { pendingLine } from "../open-bill";
import type { PayDoor } from "../places";
import { clockSkew, needsGuest } from "../visit";
import { bidSizeKey, clockLabel, liveBid, secondsLeftAt, wholePct } from "../bids";
import { useBids } from "../use-bids";
import { OPEN_BILL_READ_MS } from "../use-open-bill";
import { CARDS_BOX_MIN, CardsBox } from "./cards-box";

/** The cards count minutes: they are drawn again four times in one, while the
 *  page's own clocks tick every second. */
const CARDS_TICK_MS = 15_000;

/** THE PAY PAGE (Pato, 2026-12-28, MESITA-8099; the canvas "Mesita app: Pay
 *  page", designs/pay-page): Mesita Mini's dark header with the Method chip;
 *  Buy Credits in green and Pay Bill in pink, which reads See your bill while
 *  one is open; a live bid; then the black box with the guest's cards. Gift
 *  Credits is inside each card, Method is the chip, Tickets are inside each
 *  card and at Me › Tickets. */
export function PayScreen({
  onList,
  onCode,
  onCard,
  onMethod,
  onBid,
}: {
  /** Pay Bill or Buy Credits: that tile's list of places (MESITA-5207). */
  onList: (door: PayDoor) => void;
  onCode: (id: string) => void;
  /** A card: that place's own page, never the QR. */
  onCard: (placeId: string) => void;
  /** The header's Method chip: Payment methods. */
  onMethod: () => void;
  /** The live bid's row (MESITA-6543): the bid as it waits. */
  onBid: () => void;
}) {
  const t = useT();
  // A purchase still confirming reads again until the server settles it.
  const credits = useQuery({
    ...walletQuery(payWalletFrom),
    refetchInterval: (query) => (query.state.data?.settling === true ? SETTLING_READ_MS : false),
  });
  // THE PAGE IS ONE SCREEN TALL (MESITA-6986): the cards scroll inside their
  // box and the tiles stay put. Where the tiles leave less than one whole card
  // (a small phone, big letters), the page scrolls instead. It keeps its
  // height under the keyboard, which on some phones shrinks the screen.
  const [page, setPage] = useState({ width: 0, height: 0 });
  const [topHeight, setTopHeight] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // The Pay Bill tile follows the open bill while the tab is in front
  // (MESITA-5993): a ticket sent, paid or ended elsewhere shows within a read.
  const focused = useIsFocused();
  const openBill = useQuery({
    ...openBillQuery,
    refetchInterval: focused ? OPEN_BILL_READ_MS : false,
  });
  const bill = needsGuest(openBill.data?.bill ?? null) ? openBill.data?.bill ?? null : null;
  // BIDS (MESITA-6543): a live bid has its row, with its time left and its
  // fixed bonus (MESITA-7662). Pay has no Bid Credits tile (Pato, 2026-12-23,
  // MESITA-7775): Bid is a choice of a place's Buy Credits.
  const bids = useBids(true).query;
  const live = bids.data ? liveBid(bids.data.bids) : null;
  const skew = openBill.data ? (clockSkew(openBill.data.serverTime, openBill.data.readAt) ?? 0) : 0;
  const landing = credits.data?.credits.some((row) => nextLanding(row.pending, now)) ?? false;
  const ticking = focused && (!!bill || !!live || landing);
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ticking]);

  return (
    <View style={styles.page}>
      <MiniHeader home onMethod={onMethod} />
      <ScrollView
        style={styles.body}
        alwaysBounceVertical={false}
        keyboardShouldPersistTaps="handled"
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setPage((was) => ({ width, height: was.width === width ? Math.max(was.height, height) : height }));
        }}
        contentContainerStyle={[styles.content, page.height > 0 ? { height: Math.max(page.height, topHeight + CARDS_BOX_MIN + space.lg * 2 + space.md) } : null]}
      >
        <View style={styles.top} onLayout={(e) => setTopHeight(e.nativeEvent.layout.height)}>
          <View style={styles.pair}>
            <Tile
              testID="buy-credits"
              fill={colors.prepay}
              title={t("app.label.buyCredits")}
              lines={[t("pay.tile.prepay")]}
              mark={<Text role="title" style={styles.percent}>%</Text>}
              onPress={() => onList("prepay")}
            />
            <Tile
              testID="pay-bill"
              fill={colors.buttonMain}
              title={bill ? t("pay.tile.seeBill") : t("pay.payBill")}
              lines={
                bill
                  ? [
                      bill.place.name ?? t("pay.pending.yourBill"),
                      moneyLabel(bill.quote ? bill.quote.outsideCents : (bill.billCents ?? 0) + bill.tipCents, bill.currency),
                      pendingLine(bill, now, skew),
                    ]
                  : [t("pay.tile.pay")]
              }
              mark={<Icon strokeWidth={2.25} name="qr" size={24} color={colors.buttonMain} />}
              onPress={() => (bill ? onCode(bill.place.id ?? "") : onList("pay"))}
            />
          </View>
          {live && bids.data ? (
            <LiveBidRow
              time={clockLabel(Math.floor(secondsLeftAt(live, bids.data.readAt, now)))}
              size={bidSizeKey(live)}
              pct={wholePct(live.bonus_bps)}
              onPress={onBid}
            />
          ) : null}
        </View>
        <CardsBox
          cards={credits.data?.credits}
          settling={credits.data?.settling === true}
          // The cards last read stay while a new read fails.
          failed={credits.isError && !credits.data}
          now={now - (now % CARDS_TICK_MS)}
          onOpen={onCard}
          onBuy={() => onList("prepay")}
          onRetry={() => void credits.refetch()}
        />
      </ScrollView>
    </View>
  );
}

/** Buy Credits or Pay Bill: half of the row, a dark circle with its mark in
 *  the tile's colour, its name and what it does. An open bill's place, amount
 *  and state are a line each. */
function Tile({ fill, title, lines, mark, onPress, testID }: { fill: string; title: string; lines: readonly string[]; mark: ReactNode; onPress: () => void; testID: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      accessibilityLabel={`${title}. ${lines.join(", ")}`}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, { backgroundColor: fill }, pressed && pressedStyle]}
    >
      <View style={styles.mark}>{mark}</View>
      <Text role="payLine" numberOfLines={1} adjustsFontSizeToFit>{title}</Text>
      {lines.map((line, i) => (
        <Text key={i} role="small" style={styles.tileLine} numberOfLines={lines.length > 1 ? 1 : 2}>{line}</Text>
      ))}
    </Pressable>
  );
}

/** The live bid (MESITA-6779): its clock, its size and its bonus; opens it. */
function LiveBidRow({ time, size, pct, onPress }: { time: string; size: "small" | "big" | null; pct: string; onPress: () => void }) {
  const t = useT();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.live, pressed && pressedStyle]}>
      <View style={styles.liveMark}>
        <Icon strokeWidth={2} name="timer" size={22} color={colors.onInk} />
      </View>
      <View style={styles.flex}>
        <Text role="small" tone="muted" style={styles.digits}>{t("bids.row.time", { time })}</Text>
        <Text role="payLine">{size ? `${t(`bids.size.${size}`)} · ${t("bids.row.bonus", { pct })}` : t("bids.row.bonus", { pct })}</Text>
      </View>
      <Icon strokeWidth={2} name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  digits: { fontVariant: ["tabular-nums"] },
  page: { flex: 1, backgroundColor: colors.paper },
  body: { flex: 1 },
  content: { padding: space.lg, gap: space.md },
  top: { gap: space.md },
  pair: { flexDirection: "row", gap: space.md },
  tile: { flex: 1, minWidth: 0, borderRadius: radius.panel, paddingVertical: space.lg, paddingHorizontal: space.sm, gap: space.xs, alignItems: "center" },
  tileLine: { textAlign: "center", fontVariant: ["tabular-nums"] },
  mark: { width: 48, height: 48, borderRadius: radius.full, marginBottom: space.sm, alignItems: "center", justifyContent: "center", backgroundColor: colors.ink },
  percent: { fontWeight: weight.bold, color: colors.prepay },
  live: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.lg, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  liveMark: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.meHero, alignItems: "center", justifyContent: "center" },
});

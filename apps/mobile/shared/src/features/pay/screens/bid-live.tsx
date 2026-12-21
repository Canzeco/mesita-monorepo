import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { buttonHeight, colors, disabledOpacity, pressedStyle, radius, space, tileHeight } from "@/theme";

import { BIDS_KEY, bidMinutes, bonusBpsAt, bonusBpsExact, bonusCentsAt, cancelBid, cancelRefusal, clockLabel, fallShare, pctExact, ratePct, secondsLeftAt, wholePct, type Bid, type BidsRead } from "../bids";
import { cardDots } from "../method";
import { placeWhere } from "../places";
import { useNow, useSavedCards } from "../use-bids";
import { ChangeCardSheet } from "./change-card-sheet";
import { PlacePhoto } from "./photo";

/** The falling percent's tick: three decimals move at every one. */
const TICK_MS = 50;
/** Two reads of the same bid differ by the network's delay, well under this.
 *  More is a real change, and the clock takes the new read. */
const DRIFT_BPS = 10;

/** LIVE BID (the canvas Pato approved, MESITA-6779): the bonus if a place
 *  accepts now, falling; what is paid and what comes; the fall drawn, with
 *  the time left; the places it waits for; the card, its Change, and Cancel.
 *  While a place's Accept runs (`accepting`, MESITA-6770) it says so under
 *  the bonus, holds the bonus there, and hides Change and Cancel; the reads
 *  go on until it turns Accepted or Failed. */
export function LiveBid({ bid, read, onAddCard }: { bid: Bid; read: BidsRead; onAddCard: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  // The card a place's Accept will charge, and the sheet that changes it
  // while the bid stays live (MESITA-6762).
  const method = useSavedCards();
  const cards = method.data?.cards ?? [];
  const card = cards.find((c) => c.id === bid.card_pm_id) ?? null;
  const [changing, setChanging] = useState(false);
  const [changed, setChanged] = useState(false);
  const cancel = useMutation({
    mutationFn: () => cancelBid(bid.id),
    onSuccess: () => toast(t("bids.live.cancelled")),
    onError: (err) => toast(t(cancelRefusal(err))),
    onSettled: () => void client.invalidateQueries({ queryKey: BIDS_KEY }),
  });
  const ask = () =>
    Alert.alert(t("bids.live.cancelAsk"), t("bids.live.cancelBody"), [
      { text: t("bids.live.keep"), style: "cancel" },
      { text: t("bids.live.cancel"), style: "destructive", onPress: () => cancel.mutate() },
    ]);
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <BonusClock bid={bid} read={read} />
        {bid.accepting ? (
          <View style={styles.accepting} accessibilityLiveRegion="polite">
            <ActivityIndicator color={colors.bidDeep} />
            <Text role="payLine" tone="bidDeep" style={styles.grow}>{t("bids.live.accepting")}</Text>
          </View>
        ) : null}
        <View style={styles.places}>
          <View style={styles.waiting}>
            <Text role="payLine">{t("bids.live.waiting", { count: bid.place_ids.length })}</Text>
            <Text role="small" tone="muted">{t("bids.live.waitingLine")}</Text>
          </View>
          {bid.place_ids.map((id) => {
            const place = read.places.find((p) => p.place_id === id);
            const far = place ? placeWhere({ distance_m: place.distance_m, address: null }) : null;
            return (
              <View key={id} style={styles.place}>
                <PlacePhoto place={{ photo: place?.photo ?? null }} size={32} />
                <Text role="strong" numberOfLines={1} style={styles.grow}>{read.names[id]?.name ?? place?.name ?? t("bids.ticket.aPlace")}</Text>
                {far ? <Text role="small" tone="muted">{far}</Text> : null}
              </View>
            );
          })}
        </View>
      </ScrollView>
      {bid.accepting ? null : (
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.md }]}>
        {bid.card_pm_id && method.isSuccess ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("bids.card.title")} onPress={() => setChanging(true)} style={({ pressed }) => [styles.card, pressed && pressedStyle]}>
            <Icon strokeWidth={2.25} name="card" size={20} />
            <View style={styles.grow} accessibilityLiveRegion="polite">
              <Text role="payLine" numberOfLines={1}>{card ? cardDots(card) : t("bids.card.saved")}</Text>
              <Text role="small" tone="muted">{t(changed ? "bids.card.changed" : "bids.card.chargedOnly")}</Text>
            </View>
            <View style={styles.change}>
              <Text role="paySmall" tone="bidDeep">{t("bids.card.change")}</Text>
            </View>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: cancel.isPending }}
          disabled={cancel.isPending}
          onPress={ask}
          style={({ pressed }) => [styles.cancel, pressed && pressedStyle, cancel.isPending && { opacity: disabledOpacity }]}
        >
          <Text role="payLine">{t("bids.live.cancel")}</Text>
        </Pressable>
      </View>
      )}
      {changing && !bid.accepting ? (
        <ChangeCardSheet
          bid={bid}
          cards={cards}
          onAddCard={() => {
            setChanging(false);
            onAddCard();
          }}
          onChanged={(cardId) => {
            // The new card shows at once, before the next read.
            client.setQueriesData<BidsRead | null>({ queryKey: BIDS_KEY }, (prev) =>
              prev ? { ...prev, bids: prev.bids.map((b) => (b.id === bid.id ? { ...b, card_pm_id: cardId } : b)) } : prev,
            );
            setChanged(true);
            setChanging(false);
            void client.invalidateQueries({ queryKey: BIDS_KEY });
          }}
          onClose={() => setChanging(false)}
        />
      ) : null}
    </View>
  );
}

/** The one part that ticks. It counts from the first read it sees and keeps
 *  that count while the next reads agree, so the percent never steps back up
 *  by a read's network delay. */
function BonusClock({ bid, read }: { bid: Bid; read: BidsRead }) {
  const t = useT();
  const focused = useIsFocused();
  const now = useNow(focused, TICK_MS);
  const [from, setFrom] = useState({ bid, readAt: read.readAt });
  const agrees = from.bid.id === bid.id && Math.abs(bonusBpsExact(from.bid, from.readAt, read.readAt) - bid.bonus_bps) <= DRIFT_BPS && Math.abs(secondsLeftAt(from.bid, from.readAt, read.readAt) - bid.seconds_left) <= 3;
  if (!agrees) setFrom({ bid, readAt: read.readAt });
  const base = agrees ? from : { bid, readAt: read.readAt };

  const rules = { ...read.rules, floor_bps: bid.floor_bps, decay_bps_per_min: bid.decay_bps_per_min };
  // A place accepting holds the bonus it read (MESITA-6770): it stops falling.
  const exact = bid.accepting ? bid.bonus_bps : bonusBpsExact(base.bid, base.readAt, now);
  const left = secondsLeftAt(base.bid, base.readAt, now);
  const bonus = bid.accepting ? bonusCentsAt(bid.amount_cents, bid.bonus_bps) : bonusCentsAt(bid.amount_cents, bonusBpsAt(base.bid, base.readAt, now));
  const money = (cents: number) => moneyLabel(cents, bid.currency);

  // The line runs from (7, 7) to (295, 53) in a 302 by 60 box.
  const life = bidMinutes(rules) * 60;
  const done = life > 0 ? Math.min(1, Math.max(0, 1 - left / life)) : 1;
  const span = rules.start_bps - rules.floor_bps;
  const x = 7 + 288 * done;
  const y = span > 0 ? 53 - 46 * Math.min(1, Math.max(0, (exact - rules.floor_bps) / span)) : 53;
  const bend = fallShare(rules);
  const elbow = 7 + 288 * bend;
  const drops = t("bids.drops", { pct: ratePct(rules.decay_bps_per_min) });
  return (
    <View style={styles.blue}>
      <View style={styles.strip}>
        <Text role="payLine" tone="onBid" style={styles.grow}>{t("bids.live.ifNow")}</Text>
        <Text role="payPct" tone="onBid">{pctExact(exact)}</Text>
      </View>
      <View style={styles.blueBody}>
        <View>
          <Text role="payLine" tone="onBid">{t("bids.live.pay", { amount: money(bid.amount_cents) })}</Text>
          <Text role="payLine" tone="onBid">{t("bids.live.getNow", { amount: money(bid.amount_cents) })}</Text>
          <Text role="payLine" tone="onBid">{t("bids.live.getBonus", { amount: money(bonus), count: Math.round(read.rules.bonus_after_sec / 3600) })}</Text>
        </View>
        <View style={styles.fallBox}>
          <View accessible accessibilityRole="image" accessibilityLabel={`${wholePct(rules.start_bps)} → ${wholePct(rules.floor_bps)}, ${drops}`} style={styles.fall}>
            <Svg width="100%" height="100%" viewBox="0 0 302 60" style={styles.svg}>
              <Path d={done < bend ? `M${x} ${y} L${elbow} 53 L295 53` : `M${x} 53 L295 53`} fill="none" stroke={colors.onBidRest} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
              <Path d={done < bend ? `M7 7 L${x} ${y}` : `M7 7 L${elbow} 53 L${x} 53`} fill="none" stroke={colors.onBid} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
              <Circle cx={x} cy={y} r={13} fill={colors.onBidWash} />
              <Circle cx={x} cy={y} r={7} fill={colors.onBid} />
            </Svg>
            <Text role="chipBold" tone="onBid" style={styles.start}>{wholePct(rules.start_bps)}</Text>
            <Text role="chipBold" tone="onBid" style={styles.end}>{wholePct(rules.floor_bps)}</Text>
          </View>
          <View style={styles.fallFoot}>
            <Text role="label" tone="onBid" style={styles.grow}>{drops}</Text>
            <Icon strokeWidth={2.25} name="clock" size={16} color={colors.onBid} />
            <Text role="label" tone="onBid" style={styles.digits}>{t("bids.live.left", { time: clockLabel(Math.floor(left)) })}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  grow: { flex: 1, minWidth: 0 },
  digits: { fontVariant: ["tabular-nums"] },
  body: { padding: space.lg, gap: space.md },
  blue: { borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.bid },
  strip: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: colors.payBill },
  blueBody: { gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.lg },
  fallBox: { gap: space.md, borderRadius: radius.md, paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.md, backgroundColor: colors.onBidWash },
  fall: { width: "100%", aspectRatio: 302 / 60 },
  svg: { overflow: "visible" },
  start: { position: "absolute", left: 0, top: 22 },
  end: { position: "absolute", right: 0, top: 18 },
  fallFoot: { flexDirection: "row", alignItems: "center", gap: space.sm },
  places: { borderRadius: radius.md, backgroundColor: colors.paper },
  waiting: { paddingHorizontal: space.lg, paddingVertical: space.md },
  place: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, borderTopWidth: 1, borderTopColor: colors.fill },
  foot: { gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  card: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.md, paddingBottom: space.xs },
  change: { height: buttonHeight.small, justifyContent: "center", paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.onBidSoft },
  accepting: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.md, backgroundColor: colors.onBidSoft },
  cancel: { height: tileHeight, alignItems: "center", justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
});

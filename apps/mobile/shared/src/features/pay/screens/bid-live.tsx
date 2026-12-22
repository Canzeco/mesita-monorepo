import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { buttonHeight, colors, disabledOpacity, pressedStyle, radius, space, tileHeight } from "@/theme";

import { BIDS_KEY, bidBonus, bidPlaces, bidSizeKey, bonusHours, cancelBid, cancelRefusal, clockLabel, secondsLeftAt, type Bid, type BidsRead } from "../bids";
import { cardDots } from "../method";
import { useNow, useSavedCards } from "../use-bids";
import { BidOfferCard, BidPlaceRows } from "./bid-pieces";
import { ChangeCardSheet } from "./change-card-sheet";

/** BID SENT (MESITA-7662): the blue card of the bid, the time the places
 *  have left, each place with what it said, the card with its Change, and
 *  Cancel. Nothing ticks but the clock: the bonus is the server's, fixed.
 *  While a place's Accept runs (`accepting`, MESITA-6770) it says so and
 *  hides Change and Cancel; the reads go on until it turns Accepted or
 *  Failed. A place whose Accept met a declined card is out, the bid stays
 *  open for the others, and one line offers Change. */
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
  // A place tried to accept and the card was declined there.
  const declined = bidPlaces(bid).some((p) => p.answer === "card_declined");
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
        <BidOfferCard size={bidSizeKey(bid)} amountCents={bid.amount_cents} bonusCents={bidBonus(bid)} bonusBps={bid.bonus_bps} currency={bid.currency} hours={bonusHours(read.rules)} />
        <Countdown bid={bid} readAt={read.readAt} />
        {bid.accepting ? (
          <View style={styles.accepting} accessibilityLiveRegion="polite">
            <ActivityIndicator color={colors.bidDeep} />
            <Text role="payLine" tone="bidDeep" style={styles.grow}>{t("bids.live.accepting")}</Text>
          </View>
        ) : null}
        <BidPlaceRows bid={bid} read={read} />
        {declined && !bid.accepting ? <Text role="small" tone="danger" style={styles.center} accessibilityLiveRegion="polite">{t("bids.live.cardDeclined")}</Text> : null}
        <Text role="small" tone="muted" style={styles.center}>{`${t("bids.firstGets")}\n${t("bids.live.closeApp")}`}</Text>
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
        <Text role="caption" tone="muted" style={styles.center}>{t("bids.live.notCharged")}</Text>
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

/** The one part that ticks: minutes and seconds, counted from the server's
 *  `seconds_left` at the read, never from the phone's clock against the
 *  bid's end. */
function Countdown({ bid, readAt }: { bid: Bid; readAt: number }) {
  const t = useT();
  const focused = useIsFocused();
  const now = useNow(focused);
  const time = clockLabel(Math.floor(secondsLeftAt(bid, readAt, Math.max(now, readAt))));
  return (
    <View style={styles.clock} accessible accessibilityRole="timer" accessibilityLabel={`${time} ${t("bids.live.left")}`}>
      <Text role="bidClock">{time}</Text>
      <Text role="small" tone="muted">{t("bids.live.left")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  grow: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  body: { padding: space.lg, gap: space.md },
  clock: { alignItems: "center", gap: space.xs, paddingVertical: space.sm },
  foot: { gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  card: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.md, paddingBottom: space.xs },
  change: { height: buttonHeight.small, justifyContent: "center", paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.onBidSoft },
  accepting: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.md, backgroundColor: colors.onBidSoft },
  cancel: { height: tileHeight, alignItems: "center", justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
});

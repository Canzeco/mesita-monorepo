import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar } from "@/components/badges";
import { Text } from "@/components/text";
import { clockLabel, pctLabel } from "@/features/pay";
import { moneyLabel } from "@/generated/shared/lib/money";
import { colors, disabledOpacity, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { guestName, type PlaceBid } from "./api";

// ONE LIVE BID ON A PHONE (MESITA-6544, the web's BidsPanel block below lg):
// the guest and the time left; You receive (green) and Credit you owe (red)
// side by side; then the bold amber "N places competing" beside a
// full-height green Accept. An editor sees Accept greyed with "Only the
// owner can accept." (MESITA-6771): the clock still runs, so they can call
// the owner.

const money = (c: number, cur: string) => moneyLabel(c, cur.toUpperCase());

export function LiveBidBlock({
  bid,
  secondsLeft,
  canAccept,
  busy,
  t,
  onAccept,
  onOpen,
}: {
  bid: PlaceBid;
  secondsLeft: number;
  canAccept: boolean;
  /** Another Accept is out: this one waits. */
  busy: boolean;
  t: BusinessT;
  onAccept: () => void;
  onOpen: () => void;
}) {
  const left = Math.floor(secondsLeft);
  const off = !canAccept || bid.fits === false || left <= 0 || busy;
  return (
    <View style={styles.block}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Bid from ${guestName(bid.guest)}`} onPress={onOpen} style={styles.top}>
        <GuestAvatar photo={bid.guest.private ? null : bid.guest.avatar_url} size={28} />
        <View style={styles.flex}>
          <Text role="label" numberOfLines={1} tone={bid.guest.private ? "muted" : "ink"}>
            {guestName(bid.guest)}
          </Text>
          <Text role="caption" tone="muted" numberOfLines={1}>
            {money(bid.amount_cents, bid.currency)} · {bid.bonus_bps <= bid.floor_bps ? `${pctLabel(bid.bonus_bps)} · ${t("bids.lowest")}` : `${t("bids.falling")} ${pctLabel(bid.bonus_bps)}`}
          </Text>
        </View>
        {left > 0 ? (
          <Text role="label" style={styles.num} accessibilityRole="timer" accessibilityLabel={t("bids.clockLabel", { time: clockLabel(left) })}>
            {clockLabel(left)}
          </Text>
        ) : (
          <Text role="small" tone="muted">
            {t("bids.timeUp")}
          </Text>
        )}
      </Pressable>
      <View style={styles.pair}>
        <View style={styles.flex}>
          <Text role="caption" tone="muted">
            You receive
          </Text>
          <Text role="strong" tone="statusGreenInk" style={styles.num}>
            {money(bid.place_cents, bid.currency)}
          </Text>
        </View>
        <View style={styles.flex}>
          <Text role="caption" tone="muted">
            Credit you owe
          </Text>
          <Text role="strong" tone="statusRedInk" style={styles.num}>
            {money(bid.credit_cents, bid.currency)}
          </Text>
        </View>
      </View>
      <View style={styles.row}>
        <View style={styles.amber}>
          <Text role="label" tone="statusAmberInk" style={styles.bold}>
            {t("bids.placesCompeting", { count: bid.places_count })}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Accept ${guestName(bid.guest)}'s bid`}
          accessibilityHint={canAccept ? undefined : t("bids.ownerOnly")}
          accessibilityState={{ disabled: off }}
          disabled={off}
          onPress={onAccept}
          style={({ pressed }) => [styles.accept, (off || pressed) && styles.dim]}
        >
          <Text role="button" tone="onBusiness">
            Accept
          </Text>
        </Pressable>
      </View>
      {!canAccept ? (
        <Text role="caption" tone="muted" style={styles.bold}>
          {t("bids.ownerOnly")}
        </Text>
      ) : bid.fits === false ? (
        <Text role="caption" tone="statusRedInk" style={styles.bold}>
          {t("bids.notEnough")}
        </Text>
      ) : null}
    </View>
  );
}

/** The green Accept, shared with the Accept sheet. */
export const acceptStyle = { backgroundColor: colors.statusGreenInk } as const;

const styles = StyleSheet.create({
  block: { gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  pair: { flexDirection: "row", gap: space.md },
  row: { flexDirection: "row", alignItems: "stretch", gap: space.md },
  amber: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: space.md, borderRadius: radius.lg, backgroundColor: colors.statusAmber },
  accept: { minHeight: 44, justifyContent: "center", paddingHorizontal: 20, borderRadius: radius.full, ...acceptStyle },
  dim: { opacity: disabledOpacity },
  num: { fontVariant: ["tabular-nums"] },
  bold: { fontWeight: "700" },
});

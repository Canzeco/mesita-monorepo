import { useIsFocused } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { features } from "@/lib/app-features";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { bidSizeKey, clockLabel, liveBid, secondsLeftAt, wholePct } from "../bids";
import { useBids, useNow } from "../use-bids";

/** THE LIVE BID'S ROW (MESITA-6543, MESITA-6779): its time left, its size and
 *  its fixed bonus (MESITA-7662); a tap opens the bid as it waits. Nothing
 *  without a live bid. On Pay. There is no Bid
 *  Credits tile (Pato, 2026-12-23, MESITA-7775): Bid is a choice of a place's
 *  Buy Credits. */
export function LiveBid({ onPress }: { onPress: () => void }) {
  const t = useT();
  const { data } = useBids(features.bids).query;
  const live = features.bids && data ? liveBid(data.bids) : null;
  const now = useNow(useIsFocused() && !!live);
  if (!data || !live) return null;
  const size = bidSizeKey(live);
  const bonus = t("bids.row.bonus", { pct: wholePct(live.bonus_bps) });
  return (
    <Pressable accessibilityRole="button" testID="live-bid" onPress={onPress} style={({ pressed }) => [styles.live, pressed && pressedStyle]}>
      <View style={styles.mark}>
        <Icon strokeWidth={2} name="timer" size={22} color={colors.onInk} />
      </View>
      <View style={styles.flex}>
        <Text role="small" tone="muted" style={styles.digits}>{t("bids.row.time", { time: clockLabel(Math.floor(secondsLeftAt(live, data.readAt, now))) })}</Text>
        <Text role="payLine">{size ? `${t(`bids.size.${size}`)} · ${bonus}` : bonus}</Text>
      </View>
      <Icon strokeWidth={2} name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  digits: { fontVariant: ["tabular-nums"] },
  live: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.lg, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  mark: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.meHero, alignItems: "center", justifyContent: "center" },
});

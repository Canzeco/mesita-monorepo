import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";

import { PageLoading } from "@/components/page-loading";
import { ErrorState } from "@/components/error-state";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space, tileHeight } from "@/theme";

import { bidMinutes, fallShare, wholePct } from "../bids";
import { useBids } from "../use-bids";

const STEPS = [
  ["bids.how.send", "bids.how.sendLine"],
  ["bids.how.compete", "bids.how.competeLine"],
  ["bids.how.credits", "bids.how.creditsLine"],
  ["bids.how.bonus", "bids.how.bonusLine"],
  ["bids.how.none", "bids.how.noneLine"],
] as const;

/** HOW BIDS WORK (the canvas Pato approved, MESITA-6779): the bonus falling,
 *  drawn from the server's rules, an empty slot where the video goes, then
 *  five steps. Got it returns. */
export function BidHowScreen({ onDone }: { onDone: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { query } = useBids();
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <PageLoading />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  if (!query.data) {
    return (
      <View style={[styles.fill, styles.center]}>
        <Text role="body" tone="muted">{t("bids.notAvailable")}</Text>
      </View>
    );
  }
  const rules = query.data.rules;
  const [start, floor] = [wholePct(rules.start_bps), wholePct(rules.floor_bps)];
  const minutes = `${bidMinutes(rules)} min`;
  const starts = t("bids.how.starts", { start, pct: wholePct(rules.decay_bps_per_min) });
  // The line runs from (8, 28) to (318, 84), flat where the bonus holds.
  const elbow = 8 + 310 * fallShare(rules);
  const line = `M8 28 L${elbow} 84 L318 84`;
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.blue}>
          <View>
            <Text role="voucherSize" tone="onBid" style={styles.kicker}>{t("bids.how.yourBonus")}</Text>
            <Text role="payLine" tone="onBid">{starts}</Text>
          </View>
          <View accessible accessibilityRole="image" accessibilityLabel={`${starts}. ${floor}, ${minutes}`} style={styles.chart}>
            <Svg width="100%" height="100%" viewBox="0 0 326 112">
              <Path d={`${line} V112 H8 Z`} fill={colors.onBidWash} />
              <Path d={line} fill="none" stroke={colors.onBid} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
              <Circle cx={8} cy={28} r={6} fill={colors.onBid} />
              <Circle cx={318} cy={84} r={6} fill={colors.onBid} />
            </Svg>
            <Text role="payTitle" tone="onBid" style={styles.start}>{start}</Text>
            <Text role="payTitle" tone="onBid" style={styles.end}>{floor}</Text>
          </View>
          <View style={styles.axis}>
            <Text role="button" tone="onBid">{t("bids.how.now")}</Text>
            <Text role="button" tone="onBid">{minutes}</Text>
          </View>
        </View>
        {/* The video's place (MESITA-7597): empty until B0 picks the video. */}
        <View style={styles.video} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Svg width={40} height={40} viewBox="0 0 40 40">
            <Circle cx={20} cy={20} r={20} fill={colors.bidWash} />
            <Path d="M16 13 L28 20 L16 27 Z" fill={colors.bid} />
          </Svg>
        </View>
        <View style={styles.steps}>
          {STEPS.map(([title, words], i) => (
            <View key={title} style={[styles.step, i > 0 && styles.rule]}>
              <View style={styles.number}>
                <Text role="paySmall" tone="onInk">{i + 1}</Text>
              </View>
              <View style={styles.grow}>
                <Text role="payLine">{t(title)}</Text>
                <Text role="small" tone="muted">{t(words, { count: Math.round(rules.bonus_after_sec / 3600) })}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.md }]}>
        <Pressable accessibilityRole="button" onPress={onDone} style={({ pressed }) => [styles.done, pressed && pressedStyle]}>
          <Text role="payLine" tone="onBid">{t("bids.how.gotIt")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  center: { alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, minWidth: 0 },
  body: { padding: space.lg, gap: space.md },
  blue: { gap: space.md, padding: space.lg, borderRadius: radius.md, backgroundColor: colors.bid },
  kicker: { marginBottom: space.xs },
  chart: { width: "100%", aspectRatio: 326 / 112 },
  start: { position: "absolute", left: "7%", top: 4 },
  end: { position: "absolute", right: 0, top: "40%" },
  axis: { flexDirection: "row", justifyContent: "space-between" },
  video: { width: "100%", aspectRatio: 16 / 9, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.paper },
  steps: { borderRadius: radius.md, backgroundColor: colors.paper },
  step: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  rule: { borderTopWidth: 1, borderTopColor: colors.fill },
  number: { width: 28, height: 28, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.ink },
  foot: { paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  done: { height: tileHeight, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.bid },
});

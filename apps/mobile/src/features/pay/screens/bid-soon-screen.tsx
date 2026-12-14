import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

// Three steps, one story (Pato, 2026-12-14, MESITA-6959): send, compete, get
// credits. The words are a preview; the live bid flow keeps its own rules.
const STEPS = [
  ["bids.soon.send", "bids.soon.sendLine"],
  ["bids.soon.compete", "bids.soon.competeLine"],
  ["bids.soon.credits", "bids.soon.creditsLine"],
] as const;

// The preview's bonus falls in one straight line from 100% to 20% over the
// hour (Pato, MESITA-6965: "just to make it funnier, it starts with 100%");
// the live bid's own decay is 50% to 20% (MESITA-6953) and is not touched.
const LINE = "M8 10 L318 88";

/** BID CREDITS IS COMING SOON (MESITA-6839): the How it works page in words,
 *  with no server read, since bids are off at launch. Got it returns. */
export function BidSoonScreen({ onDone }: { onDone: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.head}>
          <View style={styles.pill}>
            <Text role="button" tone="onBid">{t("bids.soon.soon")}</Text>
          </View>
          <Text role="payTitle" accessibilityRole="header">{t("bids.soon.title")}</Text>
          <Text role="body" tone="muted">{t("bids.soon.lede")}</Text>
        </View>
        <View style={styles.blue}>
          <View>
            <Text role="voucherSize" tone="onBid" style={styles.kicker}>{t("bids.soon.yourBonus")}</Text>
            <Text role="payLine" tone="onBid">{t("bids.soon.starts")}</Text>
            {/* A worked example, so +100% reads as money the guest gains, never loses (MESITA-6965). */}
            <Text role="body" tone="onBid" style={styles.example}>{t("bids.soon.example")}</Text>
          </View>
          <View accessible accessibilityRole="image" accessibilityLabel={t("bids.soon.starts")} style={styles.chart}>
            <Svg width="100%" height="100%" viewBox="0 0 326 112">
              <Path d={`${LINE} V112 H8 Z`} fill={colors.onBidWash} />
              <Path d={LINE} fill="none" stroke={colors.onBid} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
              <Circle cx={8} cy={10} r={6} fill={colors.onBid} />
              <Circle cx={318} cy={88} r={6} fill={colors.onBid} />
            </Svg>
            <Text role="payTitle" tone="onBid" style={styles.start}>+100%</Text>
            <Text role="payTitle" tone="onBid" style={styles.end}>+20%</Text>
          </View>
          <View style={styles.axis}>
            <Text role="button" tone="onBid">{t("bids.soon.now")}</Text>
            <Text role="button" tone="onBid">{t("bids.soon.later")}</Text>
          </View>
        </View>
        <View style={styles.steps}>
          {STEPS.map(([title, words], i) => (
            <View key={title} style={[styles.step, i > 0 && styles.rule]}>
              <View style={styles.number}>
                <Text role="paySmall" tone="onInk">{i + 1}</Text>
              </View>
              <View style={styles.grow}>
                <Text role="payLine">{t(title)}</Text>
                <Text role="small" tone="muted">{t(words)}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.md }]}>
        <Pressable accessibilityRole="button" onPress={onDone} style={({ pressed }) => [styles.done, pressed && pressedStyle]}>
          <Text role="payLine" tone="onBid">{t("bids.soon.gotIt")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  grow: { flex: 1, minWidth: 0 },
  body: { padding: space.lg, gap: space.md },
  head: { gap: space.sm, alignItems: "flex-start" },
  pill: { paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.full, backgroundColor: colors.bid },
  blue: { gap: space.md, padding: space.lg, borderRadius: 10, backgroundColor: colors.bid },
  kicker: { marginBottom: space.xs },
  chart: { width: "100%", aspectRatio: 326 / 112 },
  // Under the line's start, clear of it (MESITA-6968).
  start: { position: "absolute", left: "5%", top: "30%" },
  example: { marginTop: 6 },
  end: { position: "absolute", right: 0, top: "46%" },
  axis: { flexDirection: "row", justifyContent: "space-between" },
  steps: { borderRadius: 10, backgroundColor: colors.paper },
  step: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  rule: { borderTopWidth: 1, borderTopColor: colors.fill },
  number: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.ink },
  foot: { paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  done: { height: 48, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.bid },
});

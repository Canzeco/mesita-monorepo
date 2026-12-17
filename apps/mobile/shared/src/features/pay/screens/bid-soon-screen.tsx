import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import { BID_INTEREST_KEY, readBidInterest, saveBidInterest } from "../bids";

// Four steps, one story (Pato, MESITA-6969: "all places know it's a
// multiple bid to multiple places, so you have leverage; whichever accepts
// first wins"): pick, send to many, first to accept wins, credits land. The
// words are a preview; the live bid flow keeps its own rules.
const STEPS = [
  ["bids.soon.pick", "bids.soon.pickLine"],
  ["bids.soon.send", "bids.soon.sendLine"],
  ["bids.soon.compete", "bids.soon.competeLine"],
  ["bids.soon.credits", "bids.soon.creditsLine"],
] as const;

// When a place accepts, and the extra it adds: +50% falling one straight line
// to +20% at the hour, 10 points every 20 minutes.
const FALLS = [
  ["bids.soon.rowNow", 50],
  ["bids.soon.row20", 40],
  ["bids.soon.row40", 30],
  ["bids.soon.row60", 20],
] as const;

// The preview's extra starts at +50% and falls to +20% at the hour, as the
// live bid does (MESITA-6953). Pato tried +100% (MESITA-6965), then went
// back: "better do 50% bonus, is more realistic" (MESITA-6969).

/** BID CREDITS IS COMING SOON (MESITA-6839): the How it works page in words,
 *  since bids are off at launch. Its foot asks one thing (MESITA-7224): Tell me
 *  when it's ready saves the guest once, so the count says who wants bids;
 *  once saved it says so and Got it returns. */
export function BidSoonScreen({ onDone }: { onDone: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const interest = useQuery({ queryKey: BID_INTEREST_KEY, queryFn: ({ signal }) => readBidInterest(signal) });
  const tell = useMutation({
    mutationFn: saveBidInterest,
    onSuccess: (saved) => client.setQueryData(BID_INTEREST_KEY, saved),
    onError: () => toast(t("bids.soon.tellFailed")),
  });
  const told = interest.data === true;
  // A read that failed still offers the button: a second save changes nothing.
  const waiting = interest.isPending || tell.isPending;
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
        {/* DESIGN 2, BIG NUMBERS (Pato, MESITA-6969): what you pay against
            what you can spend, a bar split into your money and the free
            extra, then one line on how the extra falls. */}
        <View style={styles.card}>
          <View style={styles.sums}>
            <View style={styles.sum}>
              <Text role="label" tone="muted">{t("bids.soon.youPay")}</Text>
              <Text role="payPct">{t("bids.soon.pays")}</Text>
            </View>
            <Icon name="arrow-right" size={26} strokeWidth={2.5} color={colors.bid} />
            <View style={[styles.sum, styles.right]}>
              <Text role="label" tone="muted">{t("bids.soon.youSpend")}</Text>
              <Text role="payPct" tone="bid">{t("bids.soon.spends")}</Text>
            </View>
          </View>
          <View style={styles.bar} accessible={false}>
            <View style={styles.mine} />
            <View style={styles.extra} />
          </View>
          <View style={styles.legend}>
            <Text role="small" tone="muted">{t("bids.soon.yours")}</Text>
            <Text role="label" tone="bidSoftInk">{t("bids.soon.extra")}</Text>
          </View>
          {/* How the extra falls (design 3's bars, Pato, MESITA-6969: "maybe
              somewhere that 3 is clearer"): each bar is what MX$500 buys,
              yours in ink, the extra in blue, out of the MX$750 at most. */}
          <View style={styles.falls}>
            <Text role="label">{t("bids.soon.fallsTitle")}</Text>
            {FALLS.map(([when, pct]) => (
              <View key={when} style={styles.fall}>
                <Text role="small" tone="muted" style={styles.when}>{t(when)}</Text>
                <View style={styles.track}>
                  <View style={[styles.mine, { flex: 100 }]} />
                  <View style={[styles.extra, { flex: pct }]} />
                  <View style={{ flex: 50 - pct }} />
                </View>
                <Text role="label" tone="bidSoftInk" style={styles.pct}>{`+${pct}%`}</Text>
              </View>
            ))}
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
        {told ? <Text role="small" tone="muted" style={styles.told} accessibilityLiveRegion="polite">{t("bids.soon.told")}</Text> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: waiting, busy: tell.isPending }}
          disabled={waiting}
          onPress={told ? onDone : () => tell.mutate()}
          style={({ pressed }) => [styles.done, pressed && pressedStyle, waiting && { opacity: disabledOpacity }]}
        >
          <Text role="payLine" tone="onBid">{t(told ? "bids.soon.gotIt" : "bids.soon.tell")}</Text>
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
  card: { gap: space.md, padding: space.lg, borderRadius: 10, backgroundColor: colors.paper },
  sums: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: space.sm },
  sum: { gap: 2, flexShrink: 1 },
  right: { alignItems: "flex-end" },
  bar: { height: 14, flexDirection: "row", borderRadius: radius.full, overflow: "hidden" },
  // MX$500 of MX$750: two thirds yours, one third extra.
  mine: { flex: 2, backgroundColor: colors.ink },
  extra: { flex: 1, backgroundColor: colors.bid },
  legend: { flexDirection: "row", justifyContent: "space-between", gap: space.sm },
  falls: { gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.fill },
  fall: { flexDirection: "row", alignItems: "center", gap: space.sm },
  when: { width: 96 },
  track: { flex: 1, height: 10, flexDirection: "row", borderRadius: radius.full, overflow: "hidden", backgroundColor: colors.fill },
  pct: { width: 44, textAlign: "right" },
  steps: { borderRadius: 10, backgroundColor: colors.paper },
  step: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  rule: { borderTopWidth: 1, borderTopColor: colors.fill },
  number: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.ink },
  foot: { paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  told: { textAlign: "center", marginBottom: space.sm },
  done: { height: 48, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.bid },
});

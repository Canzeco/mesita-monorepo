import { Redirect } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";

import { PageLoading } from "@/components/page-loading";
import { ErrorState } from "@/components/error-state";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { BUY_CREDITS, features } from "@/lib/app-features";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space, tileHeight } from "@/theme";

import { bidCurrencyFor, bonusHours, offerBonusCents, sizesFor, wholePct, type BidOffer } from "../bids";
import { useBids } from "../use-bids";
import { BidOfferCard, BidsOff } from "./bid-pieces";

/** HOW BIDS WORK (MESITA-6779; the fixed bid, MESITA-7662): the Small Bid's
 *  blue card, an empty slot where the video goes, then six steps: pick a
 *  size, pick the places, they have their minutes, the first to accept gets
 *  it and only then is the card charged, the credits at once and the bonus
 *  later, nobody accepts and nothing is charged. Every number is the
 *  server's rules'. Got it returns. */
export function BidHowScreen(props: { onDone: () => void }) {
  // Bid Credits is off (MESITA-8235): an old link opens Buy Credits.
  return features.bids ? <HowOpen {...props} /> : <Redirect href={BUY_CREDITS} />;
}

function HowOpen({ onDone }: { onDone: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const { query } = useBids();
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <PageLoading />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  if (!query.data) return <BidsOff />;
  const rules = query.data.rules;
  // The sizes of the currency a bid would be in here: the nearest place's.
  const currency = bidCurrencyFor(query.data.places, new Set());
  const sizes = sizesFor(rules, currency);
  const first = sizes[0] ?? null;
  const hours = bonusHours(rules);
  const sized = (s: BidOffer) =>
    s.bonusBps === null
      ? t("bids.how.sizePlain", { size: t(`bids.size.${s.key}`), amount: moneyLabel(s.amountCents, currency) })
      : t("bids.how.sizeBonus", { size: t(`bids.size.${s.key}`), amount: moneyLabel(s.amountCents, currency), pct: wholePct(s.bonusBps) });
  const steps: [string, string][] = [
    [t("bids.how.size"), sizes.map(sized).join("\n")],
    [t("bids.how.places", { count: rules.min_places }), t("bids.how.placesLine", { count: rules.max_places })],
    [t("bids.how.wait", { count: rules.life_min }), t("bids.how.waitLine")],
    [t("bids.how.first"), t("bids.how.firstLine")],
    [t("bids.how.credits"), t("bids.how.creditsLine", { count: hours })],
    [t("bids.how.none"), t("bids.how.noneLine")],
  ];
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        {first ? <BidOfferCard size={first.key} amountCents={first.amountCents} bonusCents={offerBonusCents(first)} bonusBps={first.bonusBps} currency={currency} hours={hours} /> : null}
        {/* The video's place (MESITA-7597): empty until B0 picks the video. */}
        <View style={styles.video} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Svg width={40} height={40} viewBox="0 0 40 40">
            <Circle cx={20} cy={20} r={20} fill={colors.bidWash} />
            <Path d="M16 13 L28 20 L16 27 Z" fill={colors.bid} />
          </Svg>
        </View>
        <View style={styles.steps}>
          {steps.map(([title, words], i) => (
            <View key={title} style={[styles.step, i > 0 && styles.rule]}>
              <View style={styles.number}>
                <Text role="paySmall" tone="onInk">{i + 1}</Text>
              </View>
              <View style={styles.grow}>
                <Text role="payLine">{title}</Text>
                {words ? <Text role="small" tone="muted">{words}</Text> : null}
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
  grow: { flex: 1, minWidth: 0 },
  body: { padding: space.lg, gap: space.md },
  video: { width: "100%", aspectRatio: 16 / 9, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.paper },
  steps: { borderRadius: radius.md, backgroundColor: colors.paper },
  step: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  rule: { borderTopWidth: 1, borderTopColor: colors.fill },
  number: { width: 28, height: 28, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.ink },
  foot: { paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  done: { height: tileHeight, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.bid },
});

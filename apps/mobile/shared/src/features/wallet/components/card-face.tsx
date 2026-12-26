import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { Mark } from "./mark";

/** The card's three grounds; a deck of them alternates (Mesita Mini). */
const GROUNDS = [colors.creditCard, colors.ink, colors.onWineWash] as const;

/** THE LOYALTY CARD'S FACE, a bank card's shape: the place, Mesita, what the
 *  guest holds there and one pill. The Loyalty Card screen and Mesita Mini's
 *  Wallet draw this one (MESITA-8063). */
export function CardFace({ card, amount, pill, label, ground = 0 }: {
  card: { name: string; photo: string | null };
  amount: string;
  pill?: { icon: IconName; text: string } | null;
  /** What a screen reader says for the whole card. */
  label: string;
  ground?: number;
}) {
  const t = useT();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={[styles.card, { backgroundColor: GROUNDS[ground % GROUNDS.length] }]}>
      <View style={styles.top}>
        <View style={styles.place}>
          <Mark card={card} square />
          <Text role="strong" tone="onInk" numberOfLines={2} style={styles.flex}>{card.name}</Text>
        </View>
        <Text role="label" tone="creditCardSoft">Mesita</Text>
      </View>
      <View>
        <Text role="cardAmount" tone="onInk" numberOfLines={1} adjustsFontSizeToFit>{amount}</Text>
        <View style={styles.foot}>
          <Text role="button" tone="creditCardSoft" style={styles.word}>{t("pay.label.credits2")}</Text>
          {pill ? (
            <View style={styles.pill}>
              <Icon name={pill.icon} size={13} strokeWidth={2.25} color={colors.onInk} />
              <Text role="button" tone="onInk" numberOfLines={1} style={styles.digits}>{pill.text}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** The dark panel a card stands on, with what can be done under it. */
export function CardPanel({ children }: { children: ReactNode }) {
  return <View style={styles.panel}>{children}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  digits: { fontVariant: ["tabular-nums"] },
  panel: { backgroundColor: colors.meHero, borderRadius: radius.panel, padding: space.card, gap: space.card },
  // As wide as the box: the Gift Card's corner and inset (gift-card-face.tsx).
  card: { width: "100%", aspectRatio: 1.586, borderRadius: radius.panel, padding: space.lg, justifyContent: "space-between" },
  top: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.sm },
  place: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm },
  foot: { marginTop: space.xs, minHeight: 26, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  word: { letterSpacing: 1.5 },
  pill: { flexShrink: 1, minHeight: 26, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, borderRadius: radius.full, backgroundColor: colors.onInkWash },
});

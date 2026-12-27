import { Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedSoft, radius, shadow, space } from "@/theme";

import { lookOf, type CardLook } from "./card-look";
import { Mark } from "./mark";

/** How much of a card shows above the one in front of it: its place, and what
 *  the guest holds there. */
export const CARD_PEEK = 72;
/** A bank card's shape, and never too short for its stamps. */
export const cardHeight = (width: number) => Math.max(Math.round(width / 1.586), 208);

const STAMP = 26;

/** A CARD IN MESITA MINI'S WALLET (MESITA-8063): the place and, at the right,
 *  what a card behind another still says; then the credits, one note, and the
 *  visits card's stamps, the last one the reward. `whole`: the card in front,
 *  whose credits are written big, so its head does not repeat them. */
export function WalletCard({ place, height, amount, peek, note, stamps, whole, label, onPress }: {
  place: { id: string; name: string; photo: string | null };
  height: number;
  amount: string;
  /** What the head says at its right while the card is behind another. */
  peek: { icon: IconName | null; text: string } | null;
  note: { icon: IconName; text: string } | null;
  stamps: { filled: number; total: number } | null;
  whole: boolean;
  label: string;
  onPress: () => void;
}) {
  const t = useT();
  const look = lookOf(place.id);
  const ink = colors[look.tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { height, backgroundColor: look.ground, borderColor: look.edge }, pressed && pressedSoft]}
    >
      <Ring look={look} />
      <View style={styles.head}>
        <Mark card={{ name: place.name, photo: place.photo }} square />
        <Text role="strong" tone={look.tone} numberOfLines={1} style={styles.flex}>{place.name}</Text>
        {whole || !peek ? null : (
          <>
            {peek.icon ? <Icon name={peek.icon} size={16} strokeWidth={2.25} color={ink} /> : null}
            <Text role="strong" tone={look.tone} numberOfLines={1} style={styles.digits}>{peek.text}</Text>
          </>
        )}
      </View>
      <View style={styles.body}>
        <View>
          <Text role="cardAmount" tone={look.tone} numberOfLines={1} adjustsFontSizeToFit>{amount}</Text>
          <View style={styles.foot}>
            <Text role="button" tone={look.tone} style={styles.word}>{t("pay.label.credits2")}</Text>
            {note ? (
              <View style={styles.pill}>
                <Icon name={note.icon} size={13} strokeWidth={2.25} color={colors.onInk} />
                <Text role="button" tone="onInk" numberOfLines={1} style={styles.digits}>{note.text}</Text>
              </View>
            ) : null}
          </View>
        </View>
        {stamps ? <Stamps {...stamps} look={look} /> : null}
      </View>
    </Pressable>
  );
}

/** The visits card's stamps on the card itself: a check for each visit, and
 *  the gift at the end. Drawn, not read: the card's label says the count. */
function Stamps({ filled, total, look }: { filled: number; total: number; look: CardLook }) {
  const ink = colors[look.tone];
  return (
    <View style={styles.stamps} accessible={false}>
      {Array.from({ length: total }, (_, i) => {
        const on = i < filled;
        const last = i === total - 1;
        return (
          <View key={i} style={[styles.stamp, { borderColor: ink }, on && { backgroundColor: ink }]}>
            {last ? <Icon name="gift" size={14} strokeWidth={2.25} color={on ? look.ground : ink} /> : on ? <Icon name="check" size={14} strokeWidth={3} color={look.ground} /> : null}
          </View>
        );
      })}
    </View>
  );
}

/** The soft ring behind a card's words. */
function Ring({ look }: { look: CardLook }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox="0 0 100 63" preserveAspectRatio="xMaxYMin slice">
        <Circle cx={86} cy={6} r={38} fill="none" stroke={look.ring} strokeOpacity={look.ringOpacity} strokeWidth={11} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  digits: { fontVariant: ["tabular-nums"] },
  card: { width: "100%", borderRadius: radius.panel, borderWidth: 1, overflow: "hidden", boxShadow: shadow.float },
  head: { height: CARD_PEEK, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg },
  body: { flex: 1, justifyContent: "space-between", paddingHorizontal: space.lg, paddingBottom: space.lg },
  foot: { marginTop: space.xs, minHeight: 26, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  word: { letterSpacing: 1.5 },
  pill: { flexShrink: 1, minHeight: 26, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, borderRadius: radius.full, backgroundColor: colors.onInkWash },
  stamps: { flexDirection: "row", justifyContent: "space-between" },
  stamp: { width: STAMP, height: STAMP, borderRadius: radius.full, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});

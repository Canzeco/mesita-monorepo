import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedSoft, radius, shadow, space } from "@/theme";

import { MINI_LOOK as look } from "./card-look";
import { Mark } from "./mark";

/** How much of a card shows above the one in front of it: its place, and what
 *  the guest holds there. */
export const CARD_PEEK = 72;
/** A bank card's shape, and never too short for its stamps. */
export const cardHeight = (width: number) => Math.max(Math.round(width / 1.586), 208);

const STAMP = 26;
/** The place's picture: big, since the card itself is plain. */
const MARK = 48;

/** A CARD IN MESITA MINI'S WALLET (MESITA-8063): the place and, at the right,
 *  what a card behind another still says; then the credits, one note, and the
 *  visits card's stamps, the last one the reward. `whole`: the card in front,
 *  whose credits are written big, so its head does not repeat them. */
export function WalletCard({ place, height, amount, peek, notes, stamps, whole, label, onPress }: {
  place: { name: string; photo: string | null };
  height: number;
  amount: string;
  /** What the head says at its right while the card is behind another. */
  peek: { icon: IconName | null; text: string } | null;
  /** What is on its way or waiting here, the most pressing first; `bonus`: credits still to land. */
  notes: readonly { icon: IconName; text: string; bonus?: boolean }[];
  stamps: { filled: number; total: number } | null;
  whole: boolean;
  label: string;
  onPress: () => void;
}) {
  const t = useT();
  const ink = colors[look.tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { height, backgroundColor: look.ground, borderColor: look.edge }, pressed && pressedSoft]}
    >
      <View style={styles.head}>
        <Mark card={{ name: place.name, photo: place.photo }} square size={MARK} />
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
            <View style={styles.pills}>
              {notes.map((note) => (
                <View key={note.text} style={[styles.pill, note.bonus && styles.bonus]}>
                  <Icon name={note.icon} size={13} strokeWidth={2.25} color={note.bonus ? colors.bonusPillInk : ink} />
                  <Text role="button" tone={note.bonus ? "bonusPillInk" : look.tone} numberOfLines={1} style={styles.digits}>{note.text}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>
        {stamps ? <Stamps {...stamps} /> : null}
      </View>
    </Pressable>
  );
}

/** The visits card's stamps on the card itself: a check for each visit, and
 *  the gift at the end. Drawn, not read: the card's label says the count. */
function Stamps({ filled, total }: { filled: number; total: number }) {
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  digits: { fontVariant: ["tabular-nums"] },
  card: { width: "100%", borderRadius: radius.panel, borderWidth: 1, overflow: "hidden", boxShadow: shadow.rest },
  head: { height: CARD_PEEK, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg },
  body: { flex: 1, justifyContent: "space-between", paddingHorizontal: space.lg, paddingBottom: space.lg },
  foot: { marginTop: space.xs, minHeight: 26, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  word: { letterSpacing: 1.5 },
  pill: { flexShrink: 1, minHeight: 26, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, borderRadius: radius.full, backgroundColor: colors.fill },
  pills: { flexShrink: 1, flexDirection: "row", justifyContent: "flex-end", gap: space.xs },
  bonus: { backgroundColor: colors.bonusPill },
  stamps: { flexDirection: "row", justifyContent: "space-between" },
  stamp: { width: STAMP, height: STAMP, borderRadius: radius.full, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});

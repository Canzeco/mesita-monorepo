import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import type { CardColor } from "@/generated/shared/lib/card-colors";
import { cardGround, colors, pressedSoft, radius, shadow, space } from "@/theme";

import { Mark } from "./mark";

/** The place's picture: big, since the card itself is one plain colour. */
const MARK = 48;
/** How far a card runs on under the one in front of it: its round corner. */
const TUCK = radius.panel;

/** A CARD IN THE WALLET (MESITA-8063), one structure for every card (MESITA-8203;
 *  Pato, 2026-12-30: "left image and name, right amount, then pending bonuses
 *  below the name, and at the right mesita logo"): the same order as the
 *  place's own card (PlaceCard), and the same one text style. */
export function WalletCard({ place, amount, notes, front, label, onPress }: {
  /** `color`: the card's ground, the place's own (MESITA-8097). */
  place: { name: string; photo: string | null; color: CardColor };
  amount: string;
  /** What is on its way or waiting here, the most pressing first; `bonus`: credits still to land. */
  notes: readonly { icon: IconName; text: string; bonus?: boolean }[];
  /** The last card of the stack: nothing covers its foot. */
  front: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.card, !front && styles.behind, { backgroundColor: cardGround[place.color] }, pressed && pressedSoft]}
    >
      <Mark card={{ name: place.name, photo: place.photo }} size={MARK} />
      <View style={styles.flex}>
        <View style={styles.line}>
          <Text role="payLine" numberOfLines={1} style={styles.flex}>{place.name}</Text>
          <Text role="payLine" numberOfLines={1}>{amount}</Text>
        </View>
        <View style={[styles.line, styles.foot]}>
          <View style={styles.notes}>
            {/* A line each, and never cut: a refund never hides behind a bonus. */}
            {notes.map((note) => (
              <View key={note.text} style={styles.note}>
                <Icon name={note.icon} size={16} strokeWidth={2.25} color={note.bonus ? colors.bonusPillInk : colors.ink} />
                <Text role="payLine" tone={note.bonus ? "bonusPillInk" : "ink"} style={styles.flex}>{note.text}</Text>
              </View>
            ))}
          </View>
          <Text role="cardWordmark">
            mesita<Text role="cardWordmark" tone="brand">.</Text>
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { width: "100%", flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.panel, boxShadow: shadow.stack },
  behind: { paddingBottom: space.lg + TUCK, marginBottom: -TUCK },
  line: { flexDirection: "row", alignItems: "center", gap: space.md },
  foot: { alignItems: "flex-end" },
  notes: { flex: 1 },
  note: { flexDirection: "row", alignItems: "center", gap: space.xs },
});

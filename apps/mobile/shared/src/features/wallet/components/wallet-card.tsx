import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import type { CardColor } from "@/generated/shared/lib/card-colors";
import { cardGround, colors, pressedSoft, radius, space } from "@/theme";

import { Mark } from "./mark";

/** A row's height with nothing waiting; it grows with its notes. */
export const CARD_ROW = 80;

/** The place's picture: big, since the card itself is one plain colour. */
const MARK = 48;

/** A CARD IN THE WALLET (MESITA-8063), one row of the list (MESITA-8203): the
 *  place's picture and name, what waits there under the name, and the guest's
 *  credits at the right. Every card says its credits; none covers another. */
export function WalletCard({ place, amount, notes, label, onPress }: {
  /** `color`: the card's ground, the place's own (MESITA-8097). */
  place: { name: string; photo: string | null; color: CardColor };
  amount: string;
  /** What is on its way or waiting here, the most pressing first; `bonus`: credits still to land. */
  notes: readonly { icon: IconName; text: string; bonus?: boolean }[];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: cardGround[place.color] }, pressed && pressedSoft]}
    >
      <Mark card={{ name: place.name, photo: place.photo }} size={MARK} />
      <View style={styles.flex}>
        <Text role="strong" numberOfLines={1}>{place.name}</Text>
        {notes.map((note) => (
          <View key={note.text} style={styles.note}>
            <Icon name={note.icon} size={13} strokeWidth={2.25} color={note.bonus ? colors.bonusPillInk : colors.ink} />
            <Text role="button" tone={note.bonus ? "bonusPillInk" : "ink"} numberOfLines={1} style={styles.noteWords}>{note.text}</Text>
          </View>
        ))}
      </View>
      <Text role="payTitle" numberOfLines={1} style={styles.digits}>{amount}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  digits: { fontVariant: ["tabular-nums"] },
  card: { minHeight: CARD_ROW, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.panel },
  note: { flexDirection: "row", alignItems: "center", gap: space.xs },
  noteWords: { flexShrink: 1, fontVariant: ["tabular-nums"] },
});

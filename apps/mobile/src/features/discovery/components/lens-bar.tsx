import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";

import { HEADER_CONTROL, HEADER_HEIGHT } from "@/components/header";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, radius } from "@/theme";

import { LENSES, type Lens } from "../families";

type Props = {
  /** The lit segment; null lights none (a picked city's list, MESITA-6912). */
  chosen: Lens | null;
  onSelect: (lens: Lens) => void;
  /** Segments shown greyed with a lock (MESITA-6912: Nearby and Popular
   *  while a city is picked). A tap calls `onLocked`, never `onSelect`. */
  locked?: readonly Lens[];
  onLocked?: (lens: Lens) => void;
};

/** Home's top bar over the family row (Pato, MESITA-5176): three equal
 *  segments, the chosen one ink, the others the quiet grey. */
export function LensBar({ chosen, onSelect, locked = [], onLocked }: Props) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {LENSES.map((lens) => {
        const shut = locked.includes(lens.key);
        const on = !shut && lens.key === chosen;
        return (
          <Pressable
            key={lens.key}
            accessibilityRole="tab"
            accessibilityLabel={lens.label}
            accessibilityState={{ selected: on, disabled: shut }}
            onPress={() => (shut ? onLocked?.(lens.key) : onSelect(lens.key))}
            testID={shut ? `lens-${lens.key}-locked` : `lens-${lens.key}`}
            style={({ pressed }) => [
              styles.segment,
              on ? styles.on : styles.off,
              shut && styles.locked,
              pressed && styles.pressed,
            ]}
          >
            {shut ? (
              <Icon name="lock" size={16} color={colors.muted} />
            ) : (
              <Image source={lens.picture} style={styles.picture} contentFit="contain" accessible={false} />
            )}
            <Text role="label" tone={on ? "onInk" : "muted"} numberOfLines={1} style={styles.word}>
              {lens.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // 1 : 1 : 1.5 (Pato, 2026-11-29, MESITA-5216, the web's): the header's 56,
  // the boxes the location box's 40, a hairline under; the families 84.
  bar: {
    height: HEADER_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    backgroundColor: colors.paper,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  segment: {
    flex: 1,
    height: HEADER_CONTROL,
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    // MENU'S ROUNDED BOX, NOT A PILL (Pato, 2026-11-29, MESITA-5177: "menu
    // must also be a rounded box here"): the web's rounded-xl.
    borderRadius: radius.xl,
  },
  on: { backgroundColor: colors.ink, borderColor: colors.ink },
  // White with the hairline ring, like the category circles (Pato,
  // MESITA-5177: "must have white background same as the categories boxes").
  off: { backgroundColor: colors.paper, borderColor: colors.border },
  // LOCKED, NOT HIDDEN (Pato, 2026-12-14, MESITA-6912): greyed, so the
  // guest sees Nearby and Popular exist while a city is picked.
  locked: { opacity: 0.5 },
  picture: { width: 18, height: 18 },
  word: { flexShrink: 1 },
  pressed: { transform: [{ scale: 0.97 }] },
});

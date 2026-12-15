import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";

import { HEADER_CONTROL, HEADER_HEIGHT } from "@/components/header";
import { Text } from "@/components/text";
import { colors, radius } from "@/theme";

import { type BarKey, type Segment } from "../families";

type Props = {
  /** The segments drawn: Places · Social with a city, Nearby · Popular ·
   *  Social with a point (MESITA-6945). */
  segments: readonly Segment[];
  /** The lit segment. */
  chosen: BarKey;
  onSelect: (key: BarKey) => void;
};

/** Home's top bar over the family row (Pato, MESITA-5176): equal segments,
 *  the chosen one ink, the others the quiet grey. */
export function LensBar({ segments, chosen, onSelect }: Props) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {segments.map((lens) => {
        const on = lens.key === chosen;
        return (
          <Pressable
            key={lens.key}
            accessibilityRole="tab"
            accessibilityLabel={lens.label}
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(lens.key)}
            testID={`lens-${lens.key}`}
            style={({ pressed }) => [styles.segment, on ? styles.on : styles.off, pressed && styles.pressed]}
          >
            <Image source={lens.picture} style={styles.picture} contentFit="contain" accessible={false} />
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
  // Picked is ink, like the bottom bar's picked tab (Pato, MESITA-6970:
  // "place and all is okay if dark/black, as bottom menu").
  on: { backgroundColor: colors.ink, borderColor: colors.ink },
  // White with the hairline ring, like the category circles (Pato,
  // MESITA-5177: "must have white background same as the categories boxes").
  off: { backgroundColor: colors.paper, borderColor: colors.border },
  picture: { width: 18, height: 18 },
  word: { flexShrink: 1 },
  pressed: { transform: [{ scale: 0.97 }] },
});

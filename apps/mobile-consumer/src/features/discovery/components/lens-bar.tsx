import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius } from "@/theme";

import { LENSES, type Lens } from "../families";

type Props = { chosen: Lens; onSelect: (lens: Lens) => void };

/** Home's top bar over the family row (Pato, MESITA-5176): three equal
 *  segments, the chosen one ink, the others the quiet grey. */
export function LensBar({ chosen, onSelect }: Props) {
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {LENSES.map((lens) => {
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
  bar: { flexDirection: "row", gap: 4, paddingHorizontal: 8, paddingTop: 8, backgroundColor: colors.paper },
  segment: {
    flex: 1,
    height: 36,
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
  picture: { width: 18, height: 18 },
  word: { flexShrink: 1 },
  pressed: { transform: [{ scale: 0.97 }] },
});

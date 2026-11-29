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
            <Text role="label" tone={on ? "onInk" : "ink"} numberOfLines={1}>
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
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    // A full pill, as the web's bar (MESITA-5176).
    borderRadius: radius.full,
  },
  on: { backgroundColor: colors.ink, borderColor: colors.ink },
  off: { backgroundColor: colors.fill, borderColor: colors.fill },
  pressed: { transform: [{ scale: 0.97 }] },
});

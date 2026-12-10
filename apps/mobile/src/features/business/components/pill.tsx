import { Pressable, StyleSheet } from "react-native";

import { Text } from "@/components/text";
import { colors, pressedStyle, radius } from "@/theme";

/** The console's two small pills: PRIMARY (ink) and SECONDARY (outlined).
 *  `head`: a page header's button, 44 tall as on the web at phone width
 *  (MESITA-6550/6551). */
export function Pill({ label, onPress, primary = false, head = false }: { label: string; onPress: () => void; primary?: boolean; head?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.pill, head && styles.head, primary ? styles.primary : styles.secondary, pressed && pressedStyle]}
    >
      <Text role="label" tone={primary ? "onInk" : "ink"}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { minHeight: 36, paddingHorizontal: 16, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  head: { minHeight: 44 },
  primary: { backgroundColor: colors.ink },
  secondary: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
});

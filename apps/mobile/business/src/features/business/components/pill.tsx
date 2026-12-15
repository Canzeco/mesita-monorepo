import { Pressable, StyleSheet } from "react-native";

import { usePalette } from "@/components/palette";
import { Text } from "@/components/text";
import { disabledOpacity, pressedStyle, radius } from "@/theme";

/** The console's pills (MESITA-6782): PRIMARY is wine, the page's one main
 *  action; the other is outlined. 40 tall in a row or a card, `head` 44 in a
 *  page's header, where it turns white on wine by itself. */
export function Pill({
  label,
  onPress,
  primary = false,
  head = false,
  disabled = false,
  hint,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  head?: boolean;
  disabled?: boolean;
  /** The spoken name, when the word alone is not enough. */
  hint?: string;
}) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.pill,
        head && styles.head,
        primary ? { backgroundColor: palette.action, borderColor: palette.action } : { backgroundColor: palette.paper, borderColor: palette.border },
        pressed && pressedStyle,
        disabled && styles.off,
      ]}
    >
      <Text role="label" tone={primary ? "onInk" : "ink"}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { minHeight: 40, paddingHorizontal: 18, borderRadius: radius.full, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  head: { minHeight: 44, paddingHorizontal: 20 },
  off: { opacity: disabledOpacity },
});

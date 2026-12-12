import type { ComponentProps, ReactNode } from "react";
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";

import { Text } from "@/components/text";
import { colors, pressedStyle } from "@/theme";

/** One of several: Reserve's red when chosen, a grey chip when not. */
export function Choice({
  label,
  on,
  onPress,
  spoken,
  dead = false,
  bare = false,
  role = "label",
  style,
  children,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  spoken?: string;
  /** Cannot be chosen: struck through. */
  dead?: boolean;
  /** No ground until it is chosen: a calendar's day, a segment. */
  bare?: boolean;
  role?: ComponentProps<typeof Text>["role"];
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: on, disabled: dead }}
      accessibilityLabel={spoken ?? label}
      disabled={dead}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, !bare && styles.rest, style, on && styles.on, pressed && pressedStyle]}
    >
      <Text role={role} tone={on ? "onInk" : dead ? "muted" : "ink"} numberOfLines={1} style={dead && styles.dead}>{label}</Text>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  choice: { alignItems: "center", justifyContent: "center" },
  rest: { backgroundColor: colors.fill },
  on: { backgroundColor: colors.reserve },
  dead: { textDecorationLine: "line-through" },
});

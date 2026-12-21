import type { ComponentProps, ReactNode } from "react";
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";

import { Text } from "@/components/text";
import { colors, pressedStyle } from "@/theme";

/** One of several: the system's pink with dark words when chosen (MESITA-7621), white with a thin
 *  outline when not (Pato, MESITA-7401: a grey chip was the page's grey and read
 *  as a hole in the white box). One that cannot be chosen has no outline. */
export function Choice({
  label,
  on,
  onPress,
  spoken,
  dead = false,
  role = "label",
  over,
  style,
  children,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  spoken?: string;
  /** Cannot be chosen: struck through. */
  dead?: boolean;
  /** A small word over the label: a day's weekday. */
  over?: string;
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
      style={({ pressed }) => [styles.choice, styles.rest, style, dead && styles.off, on && styles.on, pressed && pressedStyle]}
    >
      {over ? <Text role="meta" tone={on ? "onButtonMain" : "muted"} numberOfLines={1}>{over}</Text> : null}
      <Text role={role} tone={on ? "onButtonMain" : dead ? "muted" : "ink"} numberOfLines={1} style={dead && styles.dead}>{label}</Text>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  choice: { alignItems: "center", justifyContent: "center" },
  rest: { borderWidth: 1, borderColor: colors.ringRest, backgroundColor: colors.paper },
  off: { borderColor: colors.paper },
  on: { borderColor: colors.buttonMain, backgroundColor: colors.buttonMain },
  dead: { textDecorationLine: "line-through" },
});

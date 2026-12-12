import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/text";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

export type TaskHeaderProps = {
  /** The task: "Pay Bill", "Reserve". */
  title: string;
  /** One grey line under it: the place. */
  line?: string | null;
  /** Something small before the pill: the clock. */
  children?: ReactNode;
  /** The one way out. None: the page's own buttons leave. `spoken` is its
   *  accessibility words when the label alone does not say what it ends. */
  pill?: { label: string; spoken?: string; disabled?: boolean; onPress: () => void } | null;
};

/** THE SMALL HEADER OF A TASK (Pato, 2026-12-11): what it is, where, and one
 *  pill to leave it. It pads the status bar, so its route hides the stack
 *  header (lint/check-top-band.mjs).
 *
 *    <TaskHeader title="Pay Bill" line="Taquería Orinoco" pill={{ label: "Cancel", onPress }} />
 */
export function TaskHeader({ title, line, children, pill }: TaskHeaderProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.band, { paddingTop: insets.top + space.xs }]}>
      <View style={styles.names}>
        <Text role="payTitle" accessibilityRole="header" numberOfLines={1}>{title}</Text>
        {line ? <Text role="small" tone="muted" numberOfLines={1}>{line}</Text> : null}
      </View>
      {children}
      {pill ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={pill.spoken ?? pill.label}
          accessibilityState={{ disabled: pill.disabled === true }}
          disabled={pill.disabled}
          onPress={pill.onPress}
          style={({ pressed }) => [styles.pill, pill.disabled && styles.off, pressed && pressedStyle]}
        >
          <Text role="paySmall">{pill.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  band: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 60, paddingHorizontal: space.lg, paddingBottom: space.sm, backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.border },
  names: { flex: 1, minWidth: 0, minHeight: 46, justifyContent: "center" },
  pill: { minHeight: 44, justifyContent: "center", paddingHorizontal: space.lg, borderRadius: radius.full, backgroundColor: colors.fill },
  off: { opacity: disabledOpacity },
});

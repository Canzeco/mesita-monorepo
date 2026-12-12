import type { ReactNode } from "react";
import { Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { colors, space } from "@/theme";

type Props = {
  children: ReactNode;
  footer?: ReactNode;
  /** A task's own band and foot (TaskHeader, StepFoot): each pads its edge. */
  header?: ReactNode;
  foot?: ReactNode;
  center?: boolean;
  /** A formSheet: its scroller must be the route's own root, or the sheet
   *  measures it as empty on iPhone. */
  sheet?: boolean;
  /** The page's own colour, for a screen that is all one state (Pay Bill's
   *  red Checkout ended, MESITA-5780). */
  tint?: string;
};

/** A page: equal insets, scrolls, its footer stays above the keyboard. */
export function Screen({ children, footer, header, foot, center = false, sheet = false, tint }: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const body = (
    <ScrollView
      style={sheet ? null : [styles.page, tint ? { backgroundColor: tint } : null]}
      contentInsetAdjustmentBehavior={header ? "never" : "automatic"}
      automaticallyAdjustKeyboardInsets={sheet}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.content, header ? styles.task : null, center && styles.center]}
    >
      {children}
    </ScrollView>
  );
  if (sheet) return body;
  // A page with a field reaches the bottom of the screen, so the keyboard
  // covers its own height of it. Measuring the page would miss a modal's top.
  const above = keyboard > 0 ? keyboard + (Platform.OS === "android" ? insets.bottom : 0) : 0;
  return (
    <View style={[styles.page, tint ? { backgroundColor: tint } : null, { paddingBottom: above }]}>
      {header}
      {body}
      {foot}
      {footer ? (
        <View style={[styles.footer, { paddingBottom: space.lg + (above > 0 ? 0 : insets.bottom) }]}>{footer}</View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { flexGrow: 1, gap: space.lg, padding: space.lg },
  task: { gap: space.md },
  center: { justifyContent: "center" },
  footer: { gap: space.sm, padding: space.lg, backgroundColor: colors.paper, borderTopWidth: 1, borderColor: colors.border },
});

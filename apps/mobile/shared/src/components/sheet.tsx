import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, Modal, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { colors, space } from "@/theme";

/** The stack's own push takes about this long. */
const SLIDE_MS = 300;

type Props = {
  open: boolean;
  /** The system's back. */
  onClose: () => void;
  children: ReactNode;
  /** No padding: a list that lays out its own column, edge to edge. */
  flush?: boolean;
};

/** A FULL-SCREEN SHEET STARTS UNDER THE STATUS BAR, NEVER BEHIND IT (Pato,
 *  2026-12-04, MESITA-5540: "Apply the safe-area inset to the header of
 *  every nested page"). It covers the whole screen, the clock and the battery
 *  included, so its first line is pushed below them here, once. IT SLIDES IN
 *  FROM THE RIGHT AND BACK OUT, AS EVERY PAGE DOES (Pato, MESITA-7135: nothing
 *  rises from the bottom). This is the only file that writes a full-screen
 *  Modal (lint/layers.mjs): the bill's Why? and Cancel, and the country list
 *  wear it. A transparent Modal elsewhere is a card over the dimmed screen and
 *  stays where it is written. */
export function Sheet({ open, onClose, children, flush = false }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // A field in the sheet: its list, its error and its buttons stay above the
  // keyboard (MESITA-7143), so what is inside needs no keyboard code.
  const keyboard = useKeyboardHeight();
  const [slide] = useState(() => new Animated.Value(0));
  // Mounted while open or sliding out.
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useEffect(() => {
    Animated.timing(slide, { toValue: open ? 1 : 0, duration: SLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
      if (finished && !open) setShown(false);
    });
  }, [open, slide]);
  return (
    <Modal visible={shown} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Animated.View
        accessibilityViewIsModal
        style={[styles.page, { paddingTop: insets.top, paddingBottom: keyboard, transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [width, 0] }) }] }]}
      >
        {flush ? children : <View style={styles.body}>{children}</View>}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  body: { flex: 1, padding: space.lg, gap: space.md },
});

import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/text";
import { colors, radius, shadow, space, toastBox } from "@/theme";

/** The tab bar's height: the line floats over it. */
const BAR = 56;

/** The system's Toast (assets/design-system/build.py, MESITA-7525): white
 *  words (subhead, semibold) on an ink capsule, at least 44 tall, 20 at the
 *  sides, `shadow-float`, near the bottom over the screen. It never takes a
 *  tap. */
export function ToastLine({ message }: { message: string | null }) {
  const insets = useSafeAreaInsets();
  if (!message) return null;
  return (
    <View pointerEvents="none" style={[styles.wrap, { bottom: insets.bottom + BAR + space.md }]}>
      <View style={styles.pill} accessibilityLiveRegion="polite" accessibilityRole="alert">
        <Text role="label" tone="onInk" style={styles.words}>
          {message}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: space.lg, right: space.lg, alignItems: "center" },
  pill: {
    maxWidth: 420,
    minHeight: toastBox.minHeight,
    justifyContent: "center",
    paddingHorizontal: toastBox.side,
    // The spec's capsule has no top or bottom padding; a line that wraps
    // keeps a small one so its words never touch the edge.
    paddingVertical: space.sm,
    borderRadius: radius.full,
    backgroundColor: colors.ink,
    boxShadow: shadow.float,
  },
  words: { textAlign: "center" },
});

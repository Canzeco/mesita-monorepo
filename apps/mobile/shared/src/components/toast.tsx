import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/text";
import { colors, radius, shadow, space } from "@/theme";

/** The tab bar's height: the line floats over it. */
const BAR = 56;

/** The app's passing line (the web's toast): an ink pill near the bottom,
 *  over the screen. It never takes a tap. */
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
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.xl,
    backgroundColor: colors.ink,
    boxShadow: shadow.float,
  },
  words: { textAlign: "center" },
});

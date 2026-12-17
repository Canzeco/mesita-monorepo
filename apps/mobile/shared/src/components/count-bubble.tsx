import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius, text } from "@/theme";

// ONE DESIGN FOR SIGNALS (Pato, 2026-12-17, MESITA-7256): a RED COUNT means
// something new the guest has not opened, the same bubble on the bar and on
// Me's cells; what is simply there ("2 upcoming") is quiet grey words, never
// red.

/** A 20pt red pill, "9+" past nine, ringed in the ground's white. Drawn, not
 *  read: what wears it says the count in its own label. */
export function CountBubble({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <View style={styles.bubble} accessible={false}>
      <Text role="meta" tone="onInk" maxFontSizeMultiplier={1} style={styles.count}>
        {count > 9 ? "9+" : String(count)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    height: 24,
    minWidth: 24,
    // px-1.5 inside the 20pt pill; the 2pt ring is the border here.
    paddingHorizontal: 6,
    borderRadius: radius.full,
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
  },
  count: { fontVariant: ["tabular-nums"], lineHeight: text.meta.fontSize },
});

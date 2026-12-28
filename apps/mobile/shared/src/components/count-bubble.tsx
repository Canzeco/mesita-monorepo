import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius, text, weight } from "@/theme";

// ONE DESIGN FOR SIGNALS (Pato, 2026-12-17, MESITA-7256): a count means
// something new the guest has not opened, the same bubble on the bar and on
// Me's cells; what is simply there ("2 upcoming") is quiet grey words, never
// a bubble. Its look is the design system's CountBubble (MESITA-7512).

/** The design system's CountBubble: a 22pt tint capsule ringed in paper, an
 *  11pt bold number in dark (caption-2), "99+" past 99. Drawn, not read:
 *  what wears it says the count in its own label. */
export function CountBubble({ count, ring }: { count: number; /** The ground it sits on, when that is not paper (Mini's dark bar). */ ring?: string }) {
  if (count <= 0) return null;
  return (
    <View style={[styles.bubble, ring ? { borderColor: ring } : null]} accessible={false}>
      <Text role="meta" maxFontSizeMultiplier={1} style={styles.count}>
        {count > 99 ? "99+" : String(count)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    height: 22,
    minWidth: 22,
    paddingHorizontal: 6,
    borderRadius: radius.full,
    // colors.reserve is the system's `tint`; on-tint is `ink`.
    backgroundColor: colors.reserve,
    borderWidth: 2,
    borderColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
  },
  count: { color: colors.ink, fontWeight: weight.bold, fontVariant: ["tabular-nums"], lineHeight: text.meta.fontSize },
});

import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

/** A line in a soft box: grey says something, amber warns. `action` is the
 *  one button that goes with it. */
export function RewardsNote({ text, tone = "grey", action, live = false }: { text: string; tone?: "grey" | "amber"; action?: ReactNode; live?: boolean }) {
  return (
    <View style={[styles.box, tone === "amber" && styles.amber]} accessibilityLiveRegion={live ? "polite" : "none"}>
      <Text role="small" tone={tone === "amber" ? "statusAmberInk" : "ink"}>
        {text}
      </Text>
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.statusGrey },
  amber: { backgroundColor: colors.statusAmber },
  action: { flexDirection: "row" },
});

import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, disabledOpacity, radius, shadow, space, text, weight } from "@/theme";

import { PAGE_INSET } from "../search-map";
import { useT } from "@/lib/i18n/useT";

/** The web's RailStepper (MESITA-5325): a small white glass box above the card (MESITA-5329, white since MESITA-6977). */
export function RailStepper({ at, of, onStep }: { at: number; of: number; onStep: (d: -1 | 1) => void }) {
  const t = useT();
  return (
    <View style={styles.stepper} testID="rail-stepper">
      <Pressable accessibilityRole="button" accessibilityLabel={t("home.label.previousPlace")} disabled={at <= 1} onPress={() => onStep(-1)} style={[styles.stepArrow, at <= 1 && styles.stepOff]}>
        <Icon strokeWidth={2.5} name="chevron-left" size={14} color={colors.ink} />
      </Pressable>
      <Text style={styles.stepCount}>{`${at}/${of}`}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t("home.label.nextPlace")} disabled={at >= of} onPress={() => onStep(1)} style={[styles.stepArrow, at >= of && styles.stepOff]}>
        <Icon strokeWidth={2.5} name="chevron-right" size={14} color={colors.ink} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // Floats above the card, out of the rail's measured box, so the map's
  // circle never shrinks for it (MESITA-5352).
  stepper: {
    position: "absolute",
    bottom: "100%",
    left: PAGE_INSET / 2 + space.xs,
    zIndex: 1,
    marginBottom: space.sm,
    height: 28,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 2,
    borderRadius: radius.full,
    // White glass like the bar and chips (Pato, MESITA-6977: "light/white too").
    backgroundColor: colors.mapGlass,
    borderWidth: 1,
    borderColor: colors.border,
    boxShadow: shadow.float,
  },
  stepArrow: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  stepOff: { opacity: disabledOpacity },
  stepCount: { ...text.xs, fontWeight: weight.semibold, color: colors.ink, fontVariant: ["tabular-nums"], paddingHorizontal: 2 },
});

import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors } from "@/theme";

import { capShown, left, resetDay, type GuestPlanView } from "../reserve-plan";
import { Box } from "./box";

/** THIS MONTH'S RESERVATIONS (MESITA-7158): the same bar on Me ›
 *  Reservations › Limits, saying how many are used, and on Reserve's first step, saying
 *  how many are left. At none left both say so and when more come. Nothing
 *  while the count is not read, or when the limit is off. */
export function MonthBar({ view, says }: { view: GuestPlanView | null; says: "used" | "left" }) {
  const t = useT();
  const locale = useLocale();
  if (!view || !capShown(view)) return null;
  const remaining = left(view);
  const used = view.cap - remaining;
  const line =
    remaining === 0
      ? t("bookings.reserve.usedCap", { cap: view.cap })
      : says === "left"
        ? t("bookings.reserve.leftThisMonth", { left: remaining, cap: view.cap })
        : t("bookings.reserve.usedThisMonth", { used, cap: view.cap });
  return (
    <Box>
      <Text role="label">{line}</Text>
      <View style={styles.track} accessible accessibilityRole="progressbar" accessibilityLabel={line} accessibilityValue={{ min: 0, max: view.cap, now: used }}>
        <View style={[styles.fill, { width: `${view.cap > 0 ? (used / view.cap) * 100 : 100}%` }]} />
      </View>
      {remaining === 0 ? <Text role="small" tone="muted">{t("bookings.reserve.moreOn", { date: resetDay(undefined, locale) })}</Text> : null}
    </Box>
  );
}

const styles = StyleSheet.create({
  track: { height: 8, borderRadius: 4, backgroundColor: colors.inkTenth, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4, backgroundColor: colors.ink },
});

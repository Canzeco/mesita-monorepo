import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors, radius } from "@/theme";

import { capShown, left, resetDay, type GuestPlanView } from "../reserve-plan";
import { Box } from "./box";

/** THIS MONTH'S RESERVATIONS (MESITA-7158), on Reserve's first step: how many
 *  are left, and at none when more come. Nothing while the count is not read,
 *  or when the limit is off. */
export function MonthBar({ view }: { view: GuestPlanView | null }) {
  const t = useT();
  const locale = useLocale();
  if (!view || !capShown(view)) return null;
  const remaining = left(view);
  const used = view.cap - remaining;
  const line =
    remaining === 0
      ? t("bookings.reserve.usedCap", { cap: view.cap })
      : t("bookings.reserve.leftThisMonth", { left: remaining, cap: view.cap });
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
  track: { height: 8, borderRadius: radius.full, backgroundColor: colors.clockTrack, overflow: "hidden" },
  fill: { height: 8, borderRadius: radius.full, backgroundColor: colors.ink },
});

import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { placeDateIso } from "@/generated/shared/lib/place-time";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import type { Reservation } from "../api";
import { timeLine, whenLine } from "../when";

/** The change the place asks for on a confirmed table (MESITA-4073): what
 *  moves, in the place's words, and that nothing moves until the guest says. */
export function AskedChange({ row }: { row: Reservation }) {
  const t = useT();
  const to = row.changeReservedAt;
  const sameDay = to ? placeDateIso(0, row.timezone, Date.parse(to)) === placeDateIso(0, row.timezone, Date.parse(row.when)) : false;
  const when = to ? (sameDay ? timeLine(to, row.timezone) : whenLine(to, row.timezone)) : "";
  const moves = when && when !== timeLine(row.when, row.timezone) ? when : "";
  const count = row.changePartySize && row.changePartySize !== row.party ? String(row.changePartySize) : "";
  const title = moves && count ? t("bookings.look.askBoth", { when: moves, count }) : count ? t("bookings.look.askPeople", { count }) : t("bookings.look.askMove", { when });
  const quote = row.changeNote ? `“${row.changeNote}” ` : "";
  return (
    <View style={styles.box}>
      <Text role="payLine" accessibilityRole="header">{title}</Text>
      <Text role="small" tone="muted">{quote + t("bookings.look.staysUntil", { time: timeLine(row.when, row.timezone) })}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.xs, borderRadius: radius.xl, backgroundColor: colors.paper, paddingHorizontal: space.lg, paddingVertical: space.md },
});

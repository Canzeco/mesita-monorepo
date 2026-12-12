import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import type { Reservation } from "../api";
import { timeLine, whenLine } from "../when";

/** The change the place asks for on a confirmed table (MESITA-4073): what
 *  moves, in the place's words, and that nothing moves until the guest says. */
export function AskedChange({ row }: { row: Reservation }) {
  const t = useT();
  const to = row.changeReservedAt ? whenLine(row.changeReservedAt, row.timezone) : null;
  return (
    <View style={styles.box}>
      <Text role="payLine" accessibilityRole="header">{t("bookings.detail.placeAsksChange")}</Text>
      {to ? <Move label={t("bookings.detail.changeTime")} from={whenLine(row.when, row.timezone)} to={to} /> : null}
      {row.changePartySize ? (
        <Move label={t("bookings.look.people")} from={row.party == null ? "" : String(row.party)} to={String(row.changePartySize)} />
      ) : null}
      {row.changeNote ? <Text role="body">{`“${row.changeNote}”`}</Text> : null}
      <Text role="small" tone="muted">{t("bookings.look.staysUntil", { time: timeLine(row.when, row.timezone) })}</Text>
    </View>
  );
}

function Move({ label, from, to }: { label: string; from: string; to: string }) {
  return (
    <View style={styles.move} accessible accessibilityLabel={`${label}: ${from} → ${to}`}>
      <Text role="body">{label}</Text>
      <View style={styles.values}>
        {from ? <Text role="small" tone="muted" style={styles.end}>{from}</Text> : null}
        <Text role="payLine" style={styles.end}>{to}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.sm, backgroundColor: colors.paper, padding: space.lg, gap: space.sm },
  move: { flexDirection: "row", alignItems: "center", gap: space.md },
  values: { flex: 1 },
  end: { textAlign: "right" },
});

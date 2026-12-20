import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { businessColors as colors, radius, type } from "@/theme";

/** `ink` (MESITA-6544, Bids): green for money the place received, red for
 *  what it owes. `note`: the one line that says what the number means, on
 *  every Activity page (MESITA-7470). */
export type Stat = { label: string; value: string; wide?: boolean; note?: string | null; ink?: "green" | "red" };

/** A Monitor page's numbers (web-business AnalyticsCard): four of them since
 *  MESITA-6549, label over a large value, two by two; a wide one takes the
 *  whole row; one quiet line may sit under a value. */
export function StatGrid({ stats }: { stats: readonly Stat[] }) {
  return (
    <View style={styles.card}>
      {stats.map((s) => (
        <View key={s.label} style={[styles.cell, s.wide ? styles.wide : styles.half]} accessible accessibilityLabel={`${s.label}: ${s.value}`}>
          <Text role="voucherNote" tone="muted" numberOfLines={1}>
            {s.label}
          </Text>
          <Text style={styles.value} tone={s.ink === "green" ? "statusGreenInk" : s.ink === "red" ? "statusRedInk" : "ink"}>
            {s.value}
          </Text>
          {s.note ? (
            <Text role="voucherNote" tone="muted" style={styles.num}>
              {s.note}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", flexWrap: "wrap", borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, overflow: "hidden" },
  cell: { padding: 16, gap: 6, marginRight: -1, marginBottom: -1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: colors.hairline },
  half: { width: "50%" },
  wide: { width: "100%" },
  num: { fontVariant: ["tabular-nums"] },
  value: { ...type.title, fontVariant: ["tabular-nums"] },
});

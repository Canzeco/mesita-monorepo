import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius, type } from "@/theme";

/** `ink` (MESITA-6544, Bids): green for money the place received. */
export type Stat = { label: string; value: string; wide?: boolean; note?: string | null; ink?: "green" };

/** A Monitor page's numbers (web-business AnalyticsCard): four of them since
 *  MESITA-6549, label over a large value, two by two; a wide one takes the
 *  whole row; one quiet line may sit under a value. */
export function StatGrid({ stats }: { stats: readonly Stat[] }) {
  return (
    <View style={styles.card}>
      {stats.map((s) => (
        <View key={s.label} style={[styles.cell, s.wide ? styles.wide : styles.half]} accessible accessibilityLabel={`${s.label}: ${s.value}`}>
          <Text role="small" tone="muted" numberOfLines={1}>
            {s.label}
          </Text>
          <Text style={styles.value} tone={s.ink === "green" ? "statusGreenInk" : "ink"}>
            {s.value}
          </Text>
          {s.note ? (
            <Text role="small" tone="muted">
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
  cell: { padding: 16, gap: 4, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  half: { width: "50%" },
  wide: { width: "100%" },
  value: { ...type.title, fontVariant: ["tabular-nums"] },
});

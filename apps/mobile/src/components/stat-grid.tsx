import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius, type } from "@/theme";

export type Stat = { label: string; value: string; wide?: boolean };

/** A Monitor page's analytics (web-business AnalyticsCard): label over a
 *  large value, two across; a wide one takes the whole row. */
export function StatGrid({ stats }: { stats: readonly Stat[] }) {
  return (
    <View style={styles.card}>
      {stats.map((s) => (
        <View key={s.label} style={[styles.cell, s.wide ? styles.wide : styles.half]} accessible accessibilityLabel={`${s.label}: ${s.value}`}>
          <Text role="small" tone="muted" numberOfLines={1}>
            {s.label}
          </Text>
          <Text style={styles.value}>{s.value}</Text>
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

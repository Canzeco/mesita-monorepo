import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius, space } from "@/theme";

/** `ink` (MESITA-6544, Bids): green (`positive`) for money the place
 *  received, red (`danger`) for what it owes. `note`: the one line that says
 *  what the number means, on every Activity page (MESITA-7470). A money
 *  `value` always carries its currency (`moneyLabel`). */
export type Stat = { label: string; value: string; wide?: boolean; note?: string | null; ink?: "green" | "red" };

/** The design system's StatGrid (assets/design-system/build.py, MESITA-7518),
 *  the twin of web-business AnalyticsCard: four numbers at most, two by two
 *  in one white 16pt-corner card split by `separator` hairlines; a 13pt muted
 *  label over a `money-title` value in tabular figures, one 13pt muted note
 *  under it; a wide one takes the whole row. No border: the white is the card
 *  on the grey page. */
export function StatGrid({ stats }: { stats: readonly Stat[] }) {
  return (
    <View style={styles.card}>
      {stats.map((s) => (
        <View key={s.label} style={[styles.cell, s.wide ? styles.wide : styles.half]} accessible accessibilityLabel={`${s.label}: ${s.value}`}>
          <Text role="voucherNote" tone="muted" numberOfLines={1}>
            {s.label}
          </Text>
          <Text role="voucherPct" tone={s.ink === "green" ? "good" : s.ink === "red" ? "danger" : "ink"}>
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
  card: { flexDirection: "row", flexWrap: "wrap", borderRadius: radius.lg, backgroundColor: colors.paper, overflow: "hidden" },
  cell: { padding: space.lg, gap: 4, marginRight: -1, marginBottom: -1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: colors.hairline },
  half: { width: "50%" },
  wide: { width: "100%" },
  num: { fontVariant: ["tabular-nums"] },
});

import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { businessColors as colors, space } from "@/theme";

const TONE = { place: colors.good, mesita: colors.brand, now: colors.good, bonus: colors.prepay } as const;
export type SplitTone = keyof typeof TONE;
export type SplitPart = { label: string; cents: number; amount: string; tone: SplitTone; note?: string };

/** A sum cut in parts (web-business SplitBarView): the title and total, a
 *  12pt bar (2pt gaps, no part thinner than 6pt), the legend, a caption. */
export function SplitBar({ title, total, parts, caption }: { title: string; total: string; parts: readonly SplitPart[]; caption?: string }) {
  const sum = parts.reduce((s, p) => s + Math.max(0, p.cents), 0);
  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text role="label">{title}</Text>
        <Text role="label" style={styles.num}>
          {total}
        </Text>
      </View>
      <View style={styles.bar} accessibilityLabel={parts.map((p) => `${p.label} ${p.amount}`).join(", ")}>
        {parts
          .filter((p) => p.cents > 0)
          .map((p) => (
            <View key={p.label} style={[styles.part, { flexGrow: sum ? p.cents / sum : 1, backgroundColor: TONE[p.tone] }]} />
          ))}
      </View>
      <View style={styles.legend}>
        {parts.map((p) => (
          <View key={p.label} style={styles.item}>
            <View style={[styles.dot, { backgroundColor: TONE[p.tone] }]} />
            <View style={styles.itemWords}>
              <View style={styles.itemRow}>
                <Text role="small" tone="muted">
                  {p.label}
                </Text>
                <Text role="label" style={styles.num}>
                  {p.amount}
                </Text>
              </View>
              {p.note ? (
                <Text role="caption" tone="muted">
                  {p.note}
                </Text>
              ) : null}
            </View>
          </View>
        ))}
      </View>
      {caption ? (
        <Text role="caption" tone="muted">
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  head: { flexDirection: "row", justifyContent: "space-between", gap: space.sm },
  num: { fontVariant: ["tabular-nums"] },
  bar: { height: 12, flexDirection: "row", gap: 2, borderRadius: 6, overflow: "hidden" },
  part: { minWidth: 6, flexBasis: 0 },
  legend: { gap: 6 },
  item: { flexDirection: "row", gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  itemWords: { flex: 1 },
  itemRow: { flexDirection: "row", justifyContent: "space-between", gap: space.sm },
});

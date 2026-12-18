import { StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, space } from "@/theme";
import { useT } from "@/lib/i18n/useT";

/** Three steps (web-business OnboardingSteps): a 2pt rule over each, the
 *  current one ink and bold, the done ones faded with a check. */
export function Steps({ labels, current }: { labels: readonly string[]; current: number }) {
  const t = useT();
  return (
    <View style={styles.row} accessibilityLabel={t("app.label.stepOf", { step: current + 1, total: labels.length, name: labels[current] ?? "" })}>
      {labels.map((label, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <View key={label} style={styles.step}>
            <View style={[styles.rule, { backgroundColor: now ? colors.ink : done ? colors.inkRing : colors.border }]} />
            <View style={styles.label}>
              {done ? <Icon name="check" size={12} color={colors.muted} /> : null}
              <Text role={now ? "button" : "caption"} tone={now ? "ink" : "muted"} numberOfLines={1}>
                {label}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm },
  step: { flex: 1, gap: 6 },
  rule: { height: 2, borderRadius: 1 },
  label: { flexDirection: "row", alignItems: "center", gap: 4 },
});

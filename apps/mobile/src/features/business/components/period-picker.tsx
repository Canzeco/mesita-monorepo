import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { colors, radius, space, weight } from "@/theme";

import { MONITOR_PERIODS, PERIOD_LABEL, setPeriod, usePeriod } from "../monitor/period";

// THE PERIOD PICKER (MESITA-6754, the web's PeriodPicker): one segmented
// control under the Analytics strip, the same on every Analytics page.

export function PeriodPicker() {
  const value = usePeriod();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Period" style={styles.wrap}>
      <View style={styles.group}>
        {MONITOR_PERIODS.map((p) => {
          const on = p === value;
          return (
            <Pressable
              key={p}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={PERIOD_LABEL[p]}
              onPress={() => setPeriod(p)}
              style={[styles.seg, on && styles.on]}
            >
              <Text role="label" numberOfLines={1} tone={on ? undefined : "muted"} style={styles.word}>
                {PERIOD_LABEL[p]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.lg, paddingTop: space.sm, backgroundColor: colors.page },
  group: { flexDirection: "row", gap: 4, padding: 4, borderRadius: radius.full, backgroundColor: colors.fill },
  seg: { flex: 1, height: 32, alignItems: "center", justifyContent: "center", paddingHorizontal: 6, borderRadius: radius.full },
  on: { backgroundColor: colors.paper },
  word: { fontWeight: weight.semibold },
});

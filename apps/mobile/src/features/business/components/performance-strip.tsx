import { StyleSheet, View } from "react-native";

import { MONITOR_PERIODS, PERIOD_LABEL, setPeriod, usePeriod } from "../monitor/period";
import { SelectPill } from "./select-pill";

// THE PERIOD (MESITA-6754, the web's PeriodPicker): under the wine header of
// every Activity page, the same pick on each. Each page is its own menu row
// since MESITA-6846, so there is no page picker here any more.

const PERIODS = MONITOR_PERIODS.map((p) => [p, PERIOD_LABEL[p]] as const);

export function PerformanceStrip() {
  const period = usePeriod();
  return (
    <View style={styles.row}>
      <SelectPill label="Period" value={period} options={PERIODS} onPick={setPeriod} style={styles.pill} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
  pill: { flex: 1, minWidth: 0 },
});

import { useRouter, type Href } from "expo-router";
import { StyleSheet, View } from "react-native";

import { TAB_META, performanceChoices, placeHref, type PlaceTab } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { MONITOR_PERIODS, PERIOD_LABEL, setPeriod, usePeriod } from "../monitor/period";
import { SelectPill } from "./select-pill";

// PERFORMANCE'S ROW (MESITA-6782, the web's PerformanceTabs at phone width):
// under the wine header, the ink select names the open page and moves to the
// others; beside it the period (MESITA-6754), the same on every page. A
// locked page shows no period: it has nothing to cut.

const PERIODS = MONITOR_PERIODS.map((p) => [p, PERIOD_LABEL[p]] as const);

export function PerformanceStrip({ placeId, tab, locked = false }: { placeId: string; tab: PlaceTab; locked?: boolean }) {
  const router = useRouter();
  const bidsOn = useBusinessIdentity().data?.flags.bids === true;
  const period = usePeriod();
  return (
    <View style={styles.row}>
      <SelectPill
        dark
        label="Page"
        value={tab}
        options={performanceChoices(bidsOn, tab).map((k) => [k, TAB_META[k].label] as const)}
        onPick={(k) => router.replace(placeHref(placeId, k) as Href)}
        style={styles.half}
      />
      {locked ? null : <SelectPill label="Period" value={period} options={PERIODS} onPick={setPeriod} style={styles.half} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10 },
  half: { flex: 1, minWidth: 0 },
});

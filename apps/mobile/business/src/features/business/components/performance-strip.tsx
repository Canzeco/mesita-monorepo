import { useRouter, type Href } from "expo-router";
import { StyleSheet, View } from "react-native";

import { TAB_META, activityChoices, placeHref, type PlaceTab } from "../access/menu";
import { useBusinessIdentity, useFramePlace } from "../access/queries";
import { MONITOR_PERIODS, PERIOD_LABEL, setPeriod, usePeriod } from "../monitor/period";
import { SelectPill } from "./select-pill";

// ACTIVITY'S ROW (MESITA-7147, the web's ActivityTabs at phone width): under
// the wine header, Profile's ink select names the open sub-page and moves to
// the others; beside it the period (MESITA-6754), the same on every one.

const PERIODS = MONITOR_PERIODS.map((p) => [p, PERIOD_LABEL[p]] as const);

export function PerformanceStrip({ placeId, tab }: { placeId: string; tab: PlaceTab }) {
  const router = useRouter();
  const bidsOn = useBusinessIdentity().data?.flags.bids === true;
  // Until payments were turned on once, only Customers, Views and Likes (MESITA-7223).
  const locked = useFramePlace(placeId).data?.onboarded === false;
  const period = usePeriod();
  return (
    <View style={styles.row}>
      <SelectPill
        dark
        label="Activity page"
        value={tab}
        options={activityChoices(bidsOn, locked, tab).map((k) => [k, TAB_META[k].label] as const)}
        onPick={(k) => router.replace(placeHref(placeId, k) as Href)}
        style={styles.half}
      />
      <SelectPill label="Period" value={period} options={PERIODS} onPick={setPeriod} style={styles.half} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10 },
  half: { flex: 1, minWidth: 0 },
});

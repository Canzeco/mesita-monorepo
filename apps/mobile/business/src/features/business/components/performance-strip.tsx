import { useRouter, type Href } from "expo-router";
import { StyleSheet, View } from "react-native";

import { TAB_META, activityChoices, isLocked, placeHref, type PlaceTab } from "../access/menu";
import { useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessT } from "../access/words";
import { MONITOR_PERIODS, PERIOD_LABEL, setPeriod, usePeriod } from "../monitor/period";
import { SelectPill } from "./select-pill";

// ACTIVITY'S ROW (MESITA-7147, the web's ActivityTabs at phone width): under
// the wine header, Profile's ink select names the open sub-page and moves to
// the others; beside it the period (MESITA-6754), the same on every one.
// Every sub-page is a choice from day one; until payments were turned on,
// the money ones say Locked, as the web's pills wear a padlock (MESITA-7586).

const PERIODS = MONITOR_PERIODS.map((p) => [p, PERIOD_LABEL[p]] as const);

export function PerformanceStrip({ placeId, tab }: { placeId: string; tab: PlaceTab }) {
  const router = useRouter();
  const flags = useBusinessIdentity().data?.flags;
  const t = useBusinessT(flags?.business_language === true);
  const bidsOn = flags?.bids === true;
  const locked = useFramePlace(placeId).data?.onboarded === false;
  const period = usePeriod();
  return (
    <View style={styles.row}>
      <SelectPill
        dark
        label={t("monitor.label.activityPage")}
        value={tab}
        options={activityChoices(bidsOn, tab).map((k) => [k, isLocked(k, locked) ? `${TAB_META[k].label} · ${t("monitor.label.locked")}` : TAB_META[k].label] as const)}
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

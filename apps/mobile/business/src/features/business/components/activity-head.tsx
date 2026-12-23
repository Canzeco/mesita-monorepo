import { useRouter, type Href } from "expo-router";

import { TAB_META, activityChoices, placeHref, type PlaceTab } from "../access/menu";
import { useBusinessIdentity, useCapabilities } from "../access/queries";
import { useBusinessT } from "../access/words";
import { MONITOR_PERIODS, PERIOD_LABEL, setPeriod, usePeriod } from "../monitor/period";
import { SelectPill } from "./select-pill";
import type { SubPages } from "./sub-page-bar";

// ACTIVITY'S HEADER (MESITA-7676, the web's at phone width): its sub-pages
// are the header's bar, and the period (MESITA-6754), the same on every one,
// is a pink select among the header's buttons. Every sub-page is a choice
// from day one, with no padlock (MESITA-7634: a locked page explains itself
// in one panel).

const PERIODS = MONITOR_PERIODS.map((p) => [p, PERIOD_LABEL[p]] as const);

/** Activity's sub-pages, for its header's bar. */
export function useActivitySubPages(placeId: string, tab: PlaceTab): SubPages<PlaceTab> {
  const router = useRouter();
  const flags = useBusinessIdentity().data?.flags;
  const t = useBusinessT(flags?.business_language === true);
  // Rewards may be on at this place alone (a test place), so it takes the id.
  const capabilities = useCapabilities(placeId);
  return {
    label: t("monitor.label.activityPage"),
    value: tab,
    items: activityChoices({ bids: flags?.bids === true, advances: flags?.special_vouchers === true }, tab, capabilities).map((k) => ({ key: k, label: TAB_META[k].label, line: t(`tabs.${TAB_META[k].line}`) })),
    onPick: (k) => router.replace(placeHref(placeId, k) as Href),
  };
}

/** The period, first among Activity's header buttons. */
export function PeriodPill() {
  const period = usePeriod();
  return <SelectPill tint label="Period" value={period} options={PERIODS} onPick={setPeriod} />;
}

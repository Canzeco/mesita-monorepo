"use client";

// The Activity pages' period (MESITA-6728, Pato 2026-12-11): one select
// among the header's controls, before Export (MESITA-7676; at the end of the
// pills before). A pick is remembered on this
// browser (a year-long cookie the server reads) and the page reads again;
// the server cuts the rows and the numbers.

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { MONITOR_PERIODS, PERIOD_LABEL, savePeriod, type MonitorPeriod } from "@/lib/monitor-period";
import { HeaderActions, PERIOD_SLOT_ID } from "@/components/shell/HeaderActions";
import { PillSelect } from "@/components/shell/PillSelect";
import { useT } from "@/i18n/useT";

export function PeriodPicker({ value }: { value: MonitorPeriod }) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const search = useSearchParams();
  const [pending, start] = useTransition();
  const pick = (p: MonitorPeriod) => {
    if (p === value) return;
    savePeriod(p);
    // The address's own ?period= would win over the cookie: drop it, keep
    // the rest (a guest or row filter).
    const q = new URLSearchParams(search?.toString() ?? "");
    const had = q.has("period");
    q.delete("period");
    const s = q.toString();
    start(() => (had ? router.replace(`${pathname}${s ? `?${s}` : ""}`) : router.refresh()));
  };
  return (
    <HeaderActions slotId={PERIOD_SLOT_ID}>
      <PillSelect header className="max-sm:flex-auto" label={t("profile.label.period")} value={value} options={MONITOR_PERIODS.map((p) => [p, PERIOD_LABEL[p]])} onPick={pick} busy={pending} />
    </HeaderActions>
  );
}

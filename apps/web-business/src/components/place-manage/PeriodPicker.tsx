"use client";

// The Analytics pages' quick period picker (MESITA-6728, Pato 2026-12-11):
// one segmented control above the numbers. A pick is remembered on this
// browser (a year-long cookie the server reads) and the page reads again;
// the server cuts the rows and the numbers.

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { MONITOR_PERIODS, PERIOD_LABEL, savePeriod, type MonitorPeriod } from "@/lib/monitor-period";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

export function PeriodPicker({ value }: { value: MonitorPeriod }) {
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
    <div role="radiogroup" aria-label="Period" className={cn("bg-muted inline-flex w-fit gap-1 rounded-full p-1", pending && "opacity-70")}>
      {MONITOR_PERIODS.map((p) => {
        const on = p === value;
        return (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => pick(p)}
            className={cn(
              "h-8 rounded-full px-3.5 text-sm font-semibold whitespace-nowrap transition-colors",
              on ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              FOCUS_RING_CLASS,
            )}
          >
            {PERIOD_LABEL[p]}
          </button>
        );
      })}
    </div>
  );
}

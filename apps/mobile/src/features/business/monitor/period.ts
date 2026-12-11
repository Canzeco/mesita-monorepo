import { useSyncExternalStore } from "react";

import { plain } from "@/lib/storage";

// THE ANALYTICS PAGES' PERIOD (MESITA-6754, the web's MESITA-6753): This week
// · This month · Last 90 days · All time. The server cuts rows and numbers on
// the place's calendar; the phone only says which. One pick for every
// Analytics page, remembered on this device; This month until the first pick.

export const MONITOR_PERIODS = ["week", "month", "90d", "all"] as const;
export type MonitorPeriod = (typeof MONITOR_PERIODS)[number];

export const PERIOD_LABEL: Record<MonitorPeriod, string> = {
  week: "This week",
  month: "This month",
  "90d": "Last 90 days",
  all: "All time",
};

const STORE_KEY = "mesita.business.monitor-period";
let current: MonitorPeriod = "month";
let loaded = false;
const listeners = new Set<() => void>();

function isPeriod(v: unknown): v is MonitorPeriod {
  return typeof v === "string" && (MONITOR_PERIODS as readonly string[]).includes(v);
}

function emit() {
  for (const fn of listeners) fn();
}

function load() {
  if (loaded) return;
  loaded = true;
  void Promise.resolve(plain.get(STORE_KEY))
    .then((v) => {
      if (isPeriod(v) && v !== current) {
        current = v;
        emit();
      }
    })
    .catch(() => {});
}

function subscribe(fn: () => void) {
  load();
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** The period now, for a read made outside a render (the Export). */
export function currentPeriod(): MonitorPeriod {
  return current;
}

export function setPeriod(p: MonitorPeriod) {
  if (p === current) return;
  current = p;
  void Promise.resolve(plain.set(STORE_KEY, p)).catch(() => {});
  emit();
}

/** The period every Analytics read and query key follows. */
export function usePeriod(): MonitorPeriod {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

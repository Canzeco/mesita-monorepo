// The Analytics pages' period (MESITA-6728): This week · This month · Last
// 90 days · All time. The server (business-place-monitor-list) cuts both the
// rows and the numbers on the place's calendar; the page only says which.
// The pick is remembered per browser in one cookie, so the server reads it
// on the first frame; a `?period=` in the address wins. Default This month.
// Client-safe: no server imports.

export const MONITOR_PERIODS = ["week", "month", "90d", "all"] as const;
export type MonitorPeriod = (typeof MONITOR_PERIODS)[number];

export const DEFAULT_PERIOD: MonitorPeriod = "month";
export const PERIOD_COOKIE = "mesita.monitor.period";

export const PERIOD_LABEL: Record<MonitorPeriod, string> = {
  week: "This week",
  month: "This month",
  "90d": "Last 90 days",
  all: "All time",
};

export function readPeriod(v: unknown): MonitorPeriod | null {
  return typeof v === "string" && (MONITOR_PERIODS as readonly string[]).includes(v) ? (v as MonitorPeriod) : null;
}

/** Remembers the pick on this browser for a year. Browser only. */
export function savePeriod(p: MonitorPeriod): void {
  document.cookie = `${PERIOD_COOKIE}=${p}; path=/; max-age=31536000; samesite=lax`;
}

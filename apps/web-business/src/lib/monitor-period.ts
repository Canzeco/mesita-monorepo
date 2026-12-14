// The Analytics pages' period (MESITA-6728): Last 7 days · Last 30 days ·
// Last 90 days · All time, rolling windows since MESITA-6863 (Pato: "if you
// say this week, if it's Tuesday it might be confusing"; This week and This
// month before; a remembered one falls back to the default). The server (business-place-monitor-list) cuts both the
// rows and the numbers on the place's calendar; the page only says which.
// The pick is remembered per browser in one cookie, so the server reads it
// on the first frame; a `?period=` in the address wins. Default Last 30 days.
// Client-safe: no server imports.

export const MONITOR_PERIODS = ["7d", "30d", "90d", "all"] as const;
export type MonitorPeriod = (typeof MONITOR_PERIODS)[number];

export const DEFAULT_PERIOD: MonitorPeriod = "30d";
export const PERIOD_COOKIE = "mesita.monitor.period";

export const PERIOD_LABEL: Record<MonitorPeriod, string> = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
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

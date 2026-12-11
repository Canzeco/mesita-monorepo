// The Analytics pages' period (MESITA-6728, Pato 2026-12-11: "this week,
// forever, the last 90 days … a quick selector"). One word from the page,
// turned into the first instant it covers, on the place's own calendar: a
// week starts Monday at midnight there, a month on the 1st. The server
// filters both the rows and the numbers by it; the page never sums.

import { zoneDay, zonedInstant, zoneMonthStart, zoneOr } from "../core/local-time.ts";

export const MONITOR_PERIODS = ["week", "month", "90d", "all"] as const;
export type MonitorPeriod = (typeof MONITOR_PERIODS)[number];

export function isMonitorPeriod(v: unknown): v is MonitorPeriod {
  return typeof v === "string" && (MONITOR_PERIODS as readonly string[]).includes(v);
}

/** The first instant `period` covers at `now` in `zone`, or null for all time. */
export function periodSince(period: MonitorPeriod, zone: string | null | undefined, now: Date): Date | null {
  const z = zoneOr(zone);
  if (period === "all") return null;
  if (period === "90d") return new Date(now.getTime() - 90 * 86_400_000);
  if (period === "month") return zoneMonthStart(now, z);
  // week: back to Monday of the place's current calendar day.
  const day = zoneDay(now, z);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 Sunday … 6 Saturday
  const back = (weekday + 6) % 7;
  const monday = new Date(Date.parse(`${day}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
  return zonedInstant(monday, "00:00", z) ?? now;
}

/** Rows newest first: keeps those at or after `since`. `cut` says a row was
 *  older, so no later page can hold one in the period. */
export function withinPeriod<T extends { at?: unknown }>(rows: T[], since: Date | null): { rows: T[]; cut: boolean } {
  if (!since) return { rows, cut: false };
  const t = since.getTime();
  const kept = rows.filter((r) => typeof r.at === "string" && Date.parse(r.at) >= t);
  return { rows: kept, cut: kept.length < rows.length };
}

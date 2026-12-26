// The Analytics pages' period (MESITA-6728, Pato 2026-12-11: "a quick
// selector"). One word from the page, turned into the first instant it
// covers. Since MESITA-6861 (Pato, 2026-12-13: "if you say this week, if it's
// Tuesday it might be confusing") the pages offer rolling windows: Last 7
// days (7d), Last 30 days (30d), Last 90 days (90d), All time. `week` and
// `month` stay for phone builds that still send them: a week from Monday at
// midnight, a month from the 1st, on the place's calendar. The server
// filters both the rows and the numbers by it; the page never sums.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { zoneDay, zonedInstant, zoneMonthStart, zoneOr } from "../core/local-time.ts";
import { readBoostPlace } from "../premier/boost.ts";

export const MONITOR_PERIODS = ["7d", "30d", "90d", "all", "week", "month"] as const;
export type MonitorPeriod = (typeof MONITOR_PERIODS)[number];

export function isMonitorPeriod(v: unknown): v is MonitorPeriod {
  return typeof v === "string" && (MONITOR_PERIODS as readonly string[]).includes(v);
}

/** The first instant `period` covers at `now` in `zone`, or null for all time. */
export function periodSince(period: MonitorPeriod, zone: string | null | undefined, now: Date): Date | null {
  const z = zoneOr(zone);
  if (period === "all") return null;
  if (period === "7d") return new Date(now.getTime() - 7 * 86_400_000);
  if (period === "30d") return new Date(now.getTime() - 30 * 86_400_000);
  if (period === "90d") return new Date(now.getTime() - 90 * 86_400_000);
  if (period === "month") return zoneMonthStart(now, z);
  // week: back to Monday of the place's current calendar day.
  const day = zoneDay(now, z);
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 Sunday … 6 Saturday
  const back = (weekday + 6) % 7;
  const monday = new Date(Date.parse(`${day}T00:00:00Z`) - back * 86_400_000).toISOString().slice(0, 10);
  return zonedInstant(monday, "00:00", z) ?? now;
}

/** A door's `period` on the place's own calendar (MESITA-6754): the first
 *  instant it covers, null for all time or no period. The place is read only
 *  for a period other than "all"; a failed read is the door's 500. */
export async function placePeriodSince(
  admin: SupabaseClient,
  placeId: string,
  period: MonitorPeriod | null | undefined,
): Promise<Date | null | Response> {
  if (period == null || period === "all") return null;
  const place = await readBoostPlace(admin, placeId);
  if (!place.ok) return json({ ok: false, error: place.error }, 500);
  return periodSince(period, place.place?.timezone, new Date());
}

/** Rows newest first: keeps those at or after `since`. `cut` says a row was
 *  older, so no later page can hold one in the period. */
export function withinPeriod<T extends { at?: unknown }>(rows: T[], since: Date | null): { rows: T[]; cut: boolean } {
  if (!since) return { rows, cut: false };
  const t = since.getTime();
  const kept = rows.filter((r) => typeof r.at === "string" && Date.parse(r.at) >= t);
  return { rows: kept, cut: kept.length < rows.length };
}

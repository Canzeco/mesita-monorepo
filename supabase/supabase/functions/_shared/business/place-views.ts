// business-place-views-get' read (MESITA-5448): impressions, clicks (stored
// and sent as `views`), likes, shares, the
// chart's days and the analytics counted in SQL (place_views_summary).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readBoostPlace } from "../premier/boost.ts";
import { type ViewsSummaryRow, viewsAnalytics } from "./views-analytics.ts";
import { periodSince, type MonitorPeriod } from "./monitor-period.ts";
import { DEFAULT_ZONE } from "../core/local-time.ts";

/** The chart's days: the period's own, 30 for all time, this week or this month
 *  (MESITA-7542; it was 30 for every period). */
export function chartDays(period: MonitorPeriod): number {
  return period === "7d" ? 7 : period === "90d" ? 90 : 30;
}

const SOURCES = ["home", "search", "memo", "social"] as const;
type DayRow = { day: string; views: number; likes: number; shares: number };
/** The place's timezone when the runtime knows it. A bad value would fail the SQL. */
export function usableTimezone(timezone: string | null | undefined): string {
  if (!timezone) return DEFAULT_ZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return timezone;
  } catch {
    return DEFAULT_ZONE;
  }
}

/** Business › Views for one place the caller may read. */
export async function readPlaceViews(admin: SupabaseClient, placeId: string, period: MonitorPeriod = "all"): Promise<Response> {
  const placeRes = await readBoostPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  const timezone = usableTimezone(placeRes.place?.timezone);
  // MESITA-6754: the totals and the analytics follow the period.
  const chart = chartDays(period);
  const since = periodSince(period, timezone, new Date())?.toISOString() ?? null;
  const viewsQ = admin.rpc("place_views_events", { p_place_id: placeId }, { count: "exact", head: true }).eq("kind", "viewed");
  const likesQ = admin.from("place_activity").select("*", { count: "exact", head: true }).eq("place_id", placeId).eq("kind", "saved");
  const sharesQ = admin.from("place_shares").select("*", { count: "exact", head: true }).eq("place_id", placeId);

  const [views, likes, shares, days, summary, impressions, seenDays, seenFrom] = await Promise.all([
    // place_views_events drops closed accounts, as the chart does.
    since ? viewsQ.gte("created_at", since) : viewsQ,
    since ? likesQ.gte("created_at", since) : likesQ,
    since ? sharesQ.gte("shared_at", since) : sharesQ,
    admin.rpc("place_views_days", { p_place_id: placeId, p_timezone: timezone, p_days: chart }),
    admin.rpc("place_views_summary", { p_place_id: placeId, ...(since ? { p_since: since } : {}) }).maybeSingle(),
    admin.rpc("place_impressions_count", { p_place_id: placeId, ...(since ? { p_since: since } : {}) }),
    admin.rpc("place_impressions_days", { p_place_id: placeId, p_timezone: timezone, p_days: chart }),
    admin.rpc("place_impressions_sources", { p_place_id: placeId, ...(since ? { p_since: since } : {}) }),
  ]);
  const failed = views.error ?? likes.error ?? shares.error ?? days.error ?? summary.error ?? impressions.error ?? seenDays.error ?? seenFrom.error;
  if (failed) return json({ ok: false, error: failed.message }, 500);

  const seen = new Map(((seenDays.data ?? []) as { day: string; impressions: number }[]).map((d) => [d.day, Number(d.impressions)]));
  const from = new Map(((seenFrom.data ?? []) as { source: string; impressions: number }[]).map((r) => [r.source, Number(r.impressions)]));
  return json({
    ok: true,
    impressions: Number(impressions.data ?? 0),
    views: views.count ?? 0,
    likes: likes.count ?? 0,
    shares: shares.count ?? 0,
    timezone,
    // Each day carries its Views beside its clicks (`views`) and likes.
    days: ((days.data ?? []) as DayRow[]).map((d) => ({ ...d, impressions: seen.get(d.day) ?? 0 })),
    // Where the card was seen, in the period (MESITA-7542).
    sources: Object.fromEntries(SOURCES.map((s) => [s, from.get(s) ?? 0])),
    analytics: viewsAnalytics(summary.data as ViewsSummaryRow | null),
  });
}

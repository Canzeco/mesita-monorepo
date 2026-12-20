// business-place-views-get' read (MESITA-5448): impressions, clicks (stored
// and sent as `views`), likes, shares, the
// chart's days and the analytics counted in SQL (place_views_summary).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readBoostPlace } from "../premier/boost.ts";
import { type ViewsSummaryRow, viewsAnalytics } from "./views-analytics.ts";
import { periodSince, type MonitorPeriod } from "./monitor-period.ts";
import { DEFAULT_ZONE } from "../core/local-time.ts";

const CHART_DAYS = 30;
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
  // MESITA-6754: the totals and the analytics follow the period; the chart
  // keeps its 30 days.
  const since = periodSince(period, timezone, new Date())?.toISOString() ?? null;
  const viewsQ = admin.rpc("place_views_events", { p_place_id: placeId }, { count: "exact", head: true }).eq("kind", "viewed");
  const likesQ = admin.from("place_activity").select("*", { count: "exact", head: true }).eq("place_id", placeId).eq("kind", "saved");
  const sharesQ = admin.from("place_shares").select("*", { count: "exact", head: true }).eq("place_id", placeId);

  const [views, likes, shares, days, summary, impressions] = await Promise.all([
    // place_views_events drops closed accounts, as the chart does.
    since ? viewsQ.gte("created_at", since) : viewsQ,
    since ? likesQ.gte("created_at", since) : likesQ,
    since ? sharesQ.gte("shared_at", since) : sharesQ,
    admin.rpc("place_views_days", { p_place_id: placeId, p_timezone: timezone, p_days: CHART_DAYS }),
    admin.rpc("place_views_summary", { p_place_id: placeId, ...(since ? { p_since: since } : {}) }).maybeSingle(),
    admin.rpc("place_impressions_count", { p_place_id: placeId, ...(since ? { p_since: since } : {}) }),
  ]);
  const failed = views.error ?? likes.error ?? shares.error ?? days.error ?? summary.error ?? impressions.error;
  if (failed) return json({ ok: false, error: failed.message }, 500);

  return json({
    ok: true,
    impressions: Number(impressions.data ?? 0),
    views: views.count ?? 0,
    likes: likes.count ?? 0,
    shares: shares.count ?? 0,
    timezone,
    days: days.data ?? [],
    analytics: viewsAnalytics(summary.data as ViewsSummaryRow | null),
  });
}

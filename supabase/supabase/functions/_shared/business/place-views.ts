// business-web-get-place-views' read (MESITA-5448): views, likes, shares, the
// chart's days and the analytics synthesized from every raw view event.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readBoostPlace } from "../premier/boost.ts";
import { synthesizeViews, type ViewEventRow } from "./views-analytics.ts";

const CHART_DAYS = 30;
const DEFAULT_TIMEZONE = "America/Mexico_City";
const PAGE = 1000;

/** The place's timezone when the runtime knows it. A bad value would fail the SQL. */
function usableTimezone(timezone: string | null | undefined): string {
  if (!timezone) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return timezone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/** Business › Views for one place the caller may read. */
export async function readPlaceViews(admin: SupabaseClient, placeId: string): Promise<Response> {
  const placeRes = await readBoostPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  const timezone = usableTimezone(placeRes.place?.timezone);

  const [views, likes, shares, days, raw] = await Promise.all([
    // place_views_events drops closed accounts, as the chart does.
    admin.rpc("place_views_events", { p_place_id: placeId }, { count: "exact", head: true }).eq("kind", "viewed"),
    admin.from("place_activity").select("*", { count: "exact", head: true }).eq("place_id", placeId).eq("kind", "saved"),
    admin.from("place_shares").select("*", { count: "exact", head: true }).eq("place_id", placeId),
    admin.rpc("place_views_days", { p_place_id: placeId, p_timezone: timezone, p_days: CHART_DAYS }),
    readViewEvents(admin, placeId),
  ]);
  const failed = views.error ?? likes.error ?? shares.error ?? days.error ?? raw.error;
  if (failed) return json({ ok: false, error: failed.message }, 500);

  return json({
    ok: true,
    views: views.count ?? 0,
    likes: likes.count ?? 0,
    shares: shares.count ?? 0,
    timezone,
    days: days.data ?? [],
    analytics: synthesizeViews(raw.rows, Date.now()),
  });
}

/** Every raw view event of the place, all time, in pages. */
async function readViewEvents(
  admin: SupabaseClient,
  placeId: string,
): Promise<{ rows: ViewEventRow[]; error: { message: string } | null }> {
  const rows: ViewEventRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .rpc("place_views_events", { p_place_id: placeId })
      .eq("kind", "viewed")
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) return { rows, error };
    const page = (data ?? []) as ViewEventRow[];
    rows.push(...page);
    if (page.length < PAGE) return { rows, error: null };
  }
}

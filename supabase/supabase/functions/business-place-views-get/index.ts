// Supabase Edge Function — business-place-views-get
//
// MESITA-3206: Business › Views. How many times signed-in guests viewed this
// place, and how many liked and shared it. A failed count is an error here,
// never a false 0: an owner reads these numbers as fact.
//
// MESITA-3392 (Pato: "every click on your profile is one view"): Views counts
// every open, from place_events, so it agrees with the chart and the log. Likes
// and Shares still count guests.
//
// MESITA-3213: and the chart's 30 days, in the place's timezone. The log is
// business-place-views-log-list.
//
// MESITA-4675 (Pato: "the whole analytics are run from all the events" on
// every load): `analytics` is synthesized here from every raw view event of
// the place (place_views_events, read in pages). Nothing is stored.
//
// Body: { place_id: uuid, period?: 7d|30d|90d|all (MESITA-6861: week|month
//         from older builds; MESITA-6754: the
//         totals and analytics; the chart shows the period's days, 30 for
//         all time; default all) }
// MESITA-7470: the pages say Clicks for what this door calls views, and
// `impressions` counts the place's card on a guest's screen (place_impressions).
//
// Response: { ok: true, impressions: number, views: number, likes: number, shares: number, timezone: string,
//             days: [{ day: "YYYY-MM-DD", impressions: number, views: number, likes: number, shares: number }],
//             sources: { home, search, memo, social } (MESITA-7542: where the card was seen),
//             analytics: ViewsAnalytics (_shared/business/views-analytics.ts) }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readPlaceViews } from "../_shared/business/place-views.ts";
import { isMonitorPeriod } from "../_shared/business/monitor-period.ts";

serveJson("business-place-views-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const period = bodyRes.body.period;
  if (period != null && !isMonitorPeriod(period)) return json({ ok: false, error: "period must be 7d, 30d, 90d or all" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  return await readPlaceViews(admin, placeId, isMonitorPeriod(period) ? period : "all");
});

// Supabase Edge Function — business-rewards-events-list
//
// MESITA-7750: Business › Activity › Rewards. What happened on the place's
// visits cards, newest first, 50 a page: joined, visit counted, reward given.
// Open to the whole team, and no Commerce account is needed. It answers no
// bill and no money: a reward and a bill are two separate records.
//
// Body: { place_id: uuid, period?: 7d|30d|90d|all, before?: the last row's id }
// Response: { ok: true, rows: [{ id, at, name, event: joined|visit|given,
//             visits, visits_to_fill }], next: number | null,
//             total: number | null (the first page's), timezone }
//   404 not_available | not_found · 503 try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isMonitorPeriod, periodSince } from "../_shared/business/monitor-period.ts";
import { usableTimezone } from "../_shared/business/place-views.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readBoostPlace } from "../_shared/premier/boost.ts";
import { listRewardEvents, readEventsBefore } from "../_shared/rewards/events.ts";
import { openGate } from "../_shared/rewards/gate.ts";

serveJson("business-rewards-events-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, period, before } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const gate = await openGate(admin, placeId);
  if (gate instanceof Response) return gate;
  if (period != null && !isMonitorPeriod(period)) return json({ ok: false, error: "period must be 7d, 30d, 90d or all" }, 400);
  const page = readEventsBefore(before);
  if ("error" in page) return json({ ok: false, error: page.error }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  try {
    const place = await readBoostPlace(admin, placeId);
    if (!place.ok) throw new Error(place.error);
    const timezone = usableTimezone(place.place?.timezone);
    const since = isMonitorPeriod(period) ? periodSince(period, timezone, new Date()) : null;
    return json({ ok: true, ...(await listRewardEvents(admin, placeId, { since, before: page.before })), timezone });
  } catch (err) {
    return failWithRequestId("business-rewards-events-list", "Couldn't load these. Try again.", err);
  }
});

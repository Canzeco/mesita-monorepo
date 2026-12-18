// Supabase Edge Function — business-place-reservations-list
//
// Business › Activity › Reservations (Pato, 2026-12-18, MESITA-7413): the
// tables guests asked for at this place through Mesita, newest ask first, a
// page at a time. Mesita sees only its own: a booking the place took by phone
// or in another system is not here, and the page says so. Read-only, open to
// the whole team. The guest's member id, phone and email never leave.
//
// Body: { place_id, before?: { created_at, id }, period?: 7d|30d|90d|all }

import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { isMonitorPeriod, periodSince } from "../_shared/business/monitor-period.ts";
import { readBoostPlace } from "../_shared/premier/boost.ts";
import { listPlaceReservations } from "../_shared/business/place-reservations.ts";
import { readReservationListFilter } from "../_shared/admin/reservations-list.ts";

serveJson("business-place-reservations-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, before, period } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (period != null && !isMonitorPeriod(period)) return json({ ok: false, error: "period must be 7d, 30d, 90d or all" }, 400);
  const page = readReservationListFilter({ before });
  if ("error" in page) return json({ ok: false, error: page.error }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  const place = await readBoostPlace(admin, placeId);
  if (!place.ok) return json({ ok: false, error: place.error }, 500);
  const timezone = place.place?.timezone ?? null;
  const since = isMonitorPeriod(period) ? periodSince(period, timezone, new Date()) : null;
  return await listPlaceReservations(admin, { placeId, timezone, since, before: page.before });
});

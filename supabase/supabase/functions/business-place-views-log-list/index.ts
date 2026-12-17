// Supabase Edge Function — business-place-views-log-list
//
// MESITA-3213: Business › Views, the log of who viewed, liked and shared this
// place, newest first, a page at a time. Who is named is the SQL's call
// (place_views_log, Social's rule). The handle is never masked here: masking is a
// rule between guests (MESITA-2594), and the owner is not one. The member id
// stops at this function.
//
// MESITA-4538: each event carries the viewer's per-place customer key (never
// the member id), and `customer` filters the log to one guest.
//
// MESITA-4678 (Pato: "Anonymous users cannot be customers. however the log
// events for views can count for anonymous. Just mention Anonymous user"): a
// signed-out open is a row with no consumer. It reads "Anonymous user", with
// no face, handle or marks, and `customer: null`, so it is never a customer.
// Branch on the missing consumer, never on `anonymous`: that flag also marks
// a signed-in guest who hides their profile.
//
// Body: { place_id: uuid, before?: the `next` of the page before, customer?: key,
//         list?: "views" (opens and shares) | "likes" (MESITA-7262; default all three kinds),
//         period?: 7d|30d|90d|all (MESITA-6861: week|month from older builds; MESITA-6754; default all) }
// Response: { ok: true,
//             events: [{ kind: "viewed" | "saved" | "shared", at,
//                        customer, person: { name, avatarUrl, handle, followers, instagram } }],
//             next: opaque page cursor | null }

import { isMonitorPeriod, periodSince } from "../_shared/business/monitor-period.ts";
import { readBoostPlace } from "../_shared/premier/boost.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { isCustomerKey } from "../_shared/business/monitor.ts";
import { decodeCursor, isViewsList, listPlaceViewsLog } from "../_shared/business/place-views-log.ts";

serveJson("business-place-views-log-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, before, customer, period, list } = bodyRes.body;
  if (list != null && !isViewsList(list)) return json({ ok: false, error: "list must be views or likes" }, 400);
  if (period != null && !isMonitorPeriod(period)) return json({ ok: false, error: "period must be 7d, 30d, 90d or all" }, 400);
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (before !== undefined && decodeCursor(before) === null) {
    return json({ ok: false, error: "before must be a page cursor" }, 400);
  }
  if (customer != null && !isCustomerKey(customer)) return json({ ok: false, error: "customer must be a customer key" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  let since: Date | null = null;
  if (isMonitorPeriod(period) && period !== "all") {
    const place = await readBoostPlace(admin, placeId);
    if (!place.ok) return json({ ok: false, error: place.error }, 500);
    since = periodSince(period, place.place?.timezone, new Date());
  }
  return await listPlaceViewsLog(admin, user.id, { placeId, before, customer, since, list: isViewsList(list) ? list : null });
});

// Supabase Edge Function — business-notices-list
//
// MESITA-8041: what a place sent to the guests who hold its Loyalty Card,
// newest first, 50 a page. Behind the flag place_notices. Open to the whole
// team: a viewer reads it and sends nothing.
//
// Body: { place_id: uuid, before?: the last row's `at` }
// Response: { ok: true, rows: [{ id, at, body, recipients }], next: string | null,
//             timezone (the place's, for the dates) }
//   404 not_available | not_found · 503 try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { listPlaceNotices } from "../_shared/business/place-notices.ts";
import { zoneOr } from "../_shared/core/local-time.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readBoostPlace } from "../_shared/premier/boost.ts";
import { openGate } from "../_shared/rewards/gate.ts";

serveJson("business-notices-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await flagOn(admin, "place_notices"))) return json({ ok: false, code: "not_available", error: "Notifications aren't available yet" }, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, before } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const gate = await openGate(admin, placeId);
  if (gate instanceof Response) return gate;
  if (before != null && (typeof before !== "string" || Number.isNaN(Date.parse(before)))) return json({ ok: false, error: "before must be a time" }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  try {
    const place = await readBoostPlace(admin, placeId);
    if (!place.ok) throw new Error(place.error);
    return json({ ok: true, ...(await listPlaceNotices(admin, placeId, typeof before === "string" ? before : null)), timezone: zoneOr(place.place?.timezone) });
  } catch (err) {
    return failWithRequestId("business-notices-list", "Couldn't load these. Try again.", err);
  }
});

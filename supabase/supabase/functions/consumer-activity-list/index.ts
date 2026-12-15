// Supabase Edge Function — consumer-activity-list
//
// Home › Social's feed (MESITA-2442, MESITA-2532): everyone's events, one
// per row, never collapsed.
//
// RANKED (MESITA-6938, Pato: "half distance de 10 y distance exponent de 3
// sin límite de radio"): the pool is the newest Latest-events events; at a
// point they are ordered by Recency × Proximity with no radius
// (activity-feed.ts socialScore, Admin › Discovery's Social row); with no
// point, newest first; with a city (`radiusKm` beside the city's centre) only
// places inside its circle, newest first, and no distanceKm. The 15 km
// circle is gone. The paging below is the place feed's; Home's ranked
// pages are slices of one read (rankedFeed).
//
// ONE PAGE AT A TIME (MESITA-3220, Pato: "use pagination loading here in
// social"): it walks back from `before` SCAN_ROWS events at a time until it
// holds PAGE_ITEMS near the guest, or has walked MAX_SCANS. `next` is where the
// following page starts, null at the end of the feed. A page can come back
// short, or empty, with a `next` when the guest's circle is sparse. The cursor
// is a place in the feed (the last row held, sealed), never an offset: new
// events land on top while the guest scrolls.
//
// The other Social reads have their own names: one person's events
// (consumer-person-get) and the guest's saves (consumer-saved-places-list).
//
// ONE PLACE (MESITA-3417, Pato: "social is just the notifications for one
// given place"): with `place_id`, the feed is that place's events alone, the
// place screen's Social tab, walked a page at a time newest first, with no
// rank and no city circle (the guest is already looking at the place); a
// point only fills distanceKm. Who is named is unchanged.
//
// ANONYMOUS (MESITA-4246): no session, or the project key, reads one page
// of the same feed with every person reduced to age, sex and Class
// (anonymousPerson) and every time to its day (coarseAt). A broken session
// is a 401, never the anonymous view.
//
// LATEST EVENTS (MESITA-4572, Pato: "display number of latest events"): the
// all-places feed shows at most `discovery_config.social.latestEvents` events
// (Admin › Discovery › Social discovery, default 100), then ends. The app
// sends `shown`, how many it already holds. A place's own feed is not capped.
// A signed-out visitor's `next` is the same sealed cursor, so no exact
// time leaves for them (MESITA-4750, MESITA-6190); the cap counts the events
// the cursor says were delivered, not the `shown` the app sends.
//
// Body: { lat?, lng?, radiusKm?, before?, place_id?, shown? }
//   radiusKm counts only with a point and > 0 (capped at 200 km): a city.
//   A page holds at most 20 items.
//   → { ok: true, viewer: "member"|"anonymous", items: [{ placeId, kind, at, person, distanceKm, place }], next,
//       blocked?: "private"|"minor"|"no_birth_year" }   (the viewer is private: no items, MESITA-4854)
//   distanceKm is the guest to the PLACE (it draws the circle and is the
//   row's "0.7 km away"). Nothing about where the EVENT happened leaves
//   this function (MESITA-2946: MESITA-2853's eventKm let two readings from
//   two spots triangulate a member).
// Refusals: 400 place_id not a Mesita id; 400 "before is not a cursor" (a
// member's `before` that does not open); 401 `session_invalid` for a broken
// session; 500 when a read fails (most with a request_id).
//
// Who appears is the SQL's call (consumer_social_level, MESITA-4850: private
// members and minors never; a name, photo and handle only at the instagram
// level; else first name, age and sex), never this file's. The guest's own row counts like anyone's,
// third person (MESITA-3051). What this file decides is whether the VIEWER
// sees full handles (MESITA-2594, seesHandles): every viewer the social
// gate does not block (socialBlocked is null, MESITA-4858), with no need of
// their own Instagram. A blocked member sees no items and the anonymous
// view no handle at all (both above).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";
import { isMesitaPlaceId } from "../_shared/social/place-activity.ts";
import { type ActivityFeedBody, listActivityFeed } from "../_shared/social/activity-feed.ts";

serveJson("consumer-activity-list", async (req) => {
  const ctx = await consumerOrAnonymousRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;

  const bodyRes = await readJson<ActivityFeedBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  // The cursor (MESITA-6190) is sealed by the server: a member's `next` and a
  // signed-out visitor's both come back as `before` and open only here; it
  // shows no time, so nothing exact leaves for a visitor (MESITA-4750).
  const before = body.before ?? null;
  const placeId = body.place_id ?? null;
  if (placeId != null && !isMesitaPlaceId(placeId)) {
    return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  }
  return await listActivityFeed({ admin, user, serviceKey: env.serviceKey }, { body, before, placeId });
});

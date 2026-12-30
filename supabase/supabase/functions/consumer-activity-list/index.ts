// Supabase Edge Function — consumer-activity-list
//
// Home › Social's feed (MESITA-2442, MESITA-2532): everyone's events, one
// per row, never collapsed.
//
// RANKED (MESITA-6938, MESITA-7448): the pool is the newest 500 events the
// viewer may see (POOL_MAX), ordered by Relevance × Distance × Time
// (activity-feed.ts socialScore, Admin › Discovery › Social), then the feed
// ends. Relevance is the person's Instagram followers, and counts only for a
// signed-in viewer. Distance counts only at a point, with no radius. With a
// city (`radiusKm` beside the city's centre) only places inside its circle
// count, ranked without distance, and no distanceKm. With no point, ranked
// without distance. A page is `discovery_config.social.batch` events, a slice
// of that order (rankedFeed).
//
// ONE PAGE AT A TIME (MESITA-3220, Pato: "use pagination loading here in
// social"): `next` is where the following page starts, null at the end of the
// feed. The cursor is sealed by the server and shows no time (MESITA-4750,
// MESITA-6190). Ranked, it holds the pool's time and how many events were
// delivered, so an event newer than the first page waits for the next refresh.
//
// The other Social reads have their own names: one person's events
// (consumer-person-get) and the guest's saves (consumer-saved-places-list).
//
// ONE PLACE (MESITA-3417, Pato: "social is just the notifications for one
// given place"): with `place_id`, the feed is that place's events alone, the
// place screen's Social tab, newest first, with no rank, no end at 500 and no
// city circle (the guest is already looking at the place); a point only fills
// distanceKm. It walks back SCAN_ROWS events at a time until it holds
// PAGE_ITEMS, or has walked MAX_SCANS, so a page can come back short, or empty,
// with a `next`; its cursor names the last row held. Who is named is unchanged.
//
// ANONYMOUS (MESITA-4246): no session, or the project key, reads the same feed
// with every person reduced to age and sex (anonymousPerson) and every time to
// its day (coarseAt), paged by the same sealed cursor. A broken session is a
// 401, never the anonymous view.
//
// Body: { lat?, lng?, radiusKm?, before?, place_id?, shown? }
//   radiusKm counts only with a point and > 0 (capped at 200 km): a city.
//   A place's page holds at most 20 items.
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
// A PRIVATE LIKE (Pato, 2026-12-30, MESITA-8173): a Private member's like comes
// as `person: { name: "A private user", private: true }` with everything else
// empty and `at` cut to its day, the same to every caller. Their views never come.
//
// Who appears is the SQL's call (consumer_social_level's rule, MESITA-4850:
// minors never, a private member only as above; a photo and handle only at the
// instagram level; else first name, age and sex), never this file's. The guest's own row counts like anyone's,
// third person (MESITA-3051). What this file decides is whether the VIEWER
// sees anyone: every viewer the social gate does not block (socialBlocked is
// null, MESITA-4858) sees each shared handle whole, with no need of their
// own Instagram. A blocked member sees no items and the anonymous view no
// handle at all (both above).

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

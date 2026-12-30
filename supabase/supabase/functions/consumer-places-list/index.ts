// Supabase Edge Function — consumer-places-list
//
// The Map view of the Area pipeline: web Search's pins. Public endpoint:
// returns places visible to consumers (state 'active'). Self-contained: no
// calls to other functions.
//
// ONE CLIENT (MESITA-6247, MESITA-7819). The door's service-role client reads
// everything: the places, through `readPlaces(…, { guestVisible: true })`,
// the filter that keeps a guest to the places a guest may see (the cards embed
// EF-only tables the anon role cannot read), and the config, because
// `app_config` is EF-only locked down. A missing EF env is the door's 500
// (`openRequest`), never a quiet answer on defaults.
//
// ONE REQUEST SHAPE — POST { google: true, lat, lng, bounds, familyKeys }:
// web Search, THE MAP PIPELINE (Area, MESITA-2302; split from the Catalog by
// MESITA-2909; `_shared/discovery/area-pipeline.ts`). THE MAP IS WHAT THE GUEST SEES
// (MESITA-2499): `bounds` is the visible map, so the zoom decides how wide
// the set is — a street close, a city wide. THE SCREEN RADIUS (MESITA-2504):
// the location is a POINT at the cross (`lat`, `lng`, the sight) inside R =
// the cross's distance to the nearest edge of the visible map
// (`screenRadiusKm`, MESITA-2511: the circle always fits on screen). R is a
// GATE and only a gate (Pato, MESITA-2909: distance "como screening dentro
// del radio, pero no la metería ya para el sorting"): Mesita's read is boxed
// to it, the Radius gate drops what lies past it, and the places inside are
// ranked with the Map row of `params.feeds` (MESITA-7432), whose Distance
// starts at 0 (no Proximity). One Premier slot follows every `premierEvery`
// regular pins (`orderFeed`); a Premier pin in one carries `ad: true`, and
// every slot counts against `map.placesShown`; ties break by id. EVERY ready
// place in the box is ranked (MESITA-2950): one SQL call, `map_rank_lanes`
// (`selectMapPool`, MESITA-6206), ranks the box, then only the kept places'
// cards are read, so a wide ring never ranks an id-ordered slice.
// The Map shows the top `map.placesShown` as cards; the ranked places after
// them, up to `map.dotsShown` in all, come back as `dots` — id, lat, lng,
// no card read — the small "zoom in here" marks (MESITA-3980). The family chip gates; the guest
// picks no mode, so `prefer` is ignored. R has no ceiling (MESITA-2918):
// however far out the guest zooms, the search is the ring they see. No
// bounds falls back to the centre inside `NO_SCREEN_RADIUS_KM` (15 km; the
// operator's `map.radiusKm` retired in MESITA-3086). The
// answer carries R and each place's breakdown for the debug readout
// (MESITA-2504). Mesita's places only; no Popularity floor (it orders the
// Search bar only), so a place with no Google numbers ranks last. A stale
// `placesScope` is ignored.
//
// Request: POST { google: true, lat, lng, bounds?, familyKeys?, kind?, limit? }.
// `kind` is the Guide's quick filter, `premier`, `partner` or `other`
// (MESITA-8161, `_shared/discovery/map-kind.ts`); anything else filters nothing.
// `google: "true"`, `nearby: true` or `nearby: "true"` also mark web Search;
// `limit` (1…200) caps the cards; `radiusKm`, when sent, must be > 0 or the
// point is invalid. Answer: { ok: true, places: [... { ad?, score?, likes? }], dots,
// radiusKm, reloadIdleSec, reloadMinViewportPct } (`score` only with Show
// Scores on).
// Anything else is refused: a GET is 405; a lat without a lng (or the
// reverse) or a point out of range is 400 `invalid_nearby`; a POST without
// the web Search marker or without a point is 400 `web_search_only`. A
// failed read is a 502 with
// `code: "places_read_failed"`, the pass, page or chunk and a requestId; the
// PostgREST message is logged, never sent. The listed `{ lat, lng }` lane and the
// GET / `{ limit }` newest-first lane retired with their last callers, and
// `discovery_config.filters` with them (MESITA-2337).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { classifyCaller } from "../_shared/core/auth.ts";
import { readGuestFamilyKeys } from "../_shared/places/place-taxonomy.ts";
import { decideNearby, wantsGoogleFill } from "../_shared/core/geo.ts";
import { type ListBody, listMapPlaces } from "../_shared/discovery/map-list.ts";

// Open to everyone (MESITA-4208): the map shows the place's offers to a
// signed-out visitor too, and no sign-in is ever required or refused. The one
// thing a session adds is who likes each place (MESITA-8205), for the phone
// app's cards: a member's id goes to `place_recent_likers`, which leaves out
// private members and anyone blocked either way. mesita.ai's Guide shows no
// people, so a signed-out answer carries no likes and reads none.
serveJson("consumer-places-list", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;

  const body = await readJsonOr<ListBody>(req, {});
  const nearbyDecision = decideNearby(body as Record<string, unknown>);
  if (nearbyDecision.mode === "invalid") {
    return json({
      ok: false,
      error: "nearby needs finite lat and lng",
      code: "invalid_nearby",
    }, 400);
  }
  // `google: true` is web Search's marker. It is the only caller left, so a
  // call without it, or without a centre, has nothing to answer.
  if (
    nearbyDecision.mode !== "ok" ||
    !wantsGoogleFill(body as Record<string, unknown>)
  ) {
    return json({
      ok: false,
      error: "consumer-places-list answers web Search only: POST { google: true, lat, lng }",
      code: "web_search_only",
    }, 400);
  }
  const guestSupers = readGuestFamilyKeys(body.familyKeys);

  const who = await classifyCaller(req, ctx.env);
  const viewerId = who.ok ? who.user?.id ?? null : null;

  return await listMapPlaces({ admin: ctx.admin }, { body, nearbyDecision, guestSupers, viewerId });
});

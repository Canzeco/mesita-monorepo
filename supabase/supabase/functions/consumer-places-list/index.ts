// Supabase Edge Function — consumer-places-list
//
// The Map view of the Area pipeline: web Search's pins. Public endpoint:
// returns places visible to consumers (state 'active'). Self-contained: no
// calls to other functions.
//
// TWO CLIENTS, ON PURPOSE (MESITA-1276). The PLACES query stays on the ANON
// client because RLS is the single source of truth for what a consumer may
// see, and routing it through service-role would quietly move that decision
// out of the database. The CONFIG read uses an admin client because
// `app_config` is EF-only locked down — anon cannot read it, and
// `loadDiscoveryConfig` swallows read errors and returns defaults, so an anon
// read here would look like it worked while enforcing nothing. A config that
// silently falls back is not enforced, which is the house definition of a bug.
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
// ranked in two lanes, no Proximity (MESITA-4454, MESITA-4514): the Map Organic row
// (((1 − w) × stars × reviews + w × growth)^GoogleExp; w is 0 with no usable
// review history; its Premier exponent is 0) and the
// Map Inorganic row over every place (× premierFactor^PremierExp; the factor
// is 1 with no plan, the Premier multiplier for Premier, MESITA-5150,
// MESITA-6694), woven by their batches like Home's (MESITA-5151: the organic
// batch, then one ad after every `params.mix.adEvery` organic places, at most
// the inorganic batch per weave; 0 = no ads; a place shows once). A Premier
// pin in an ad slot carries `ad: true`; every pin in an ad slot counts
// against `map.placesShown`; ties break by id. EVERY ready place in the box is
// ranked (MESITA-2950): one SQL call, `map_rank_lanes` (`selectMapPool`,
// MESITA-6206), ranks the box, then only
// the kept places' cards are read, so a wide ring never ranks an id-ordered
// slice.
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
// Request: POST { google: true, lat, lng, bounds?, familyKeys?, limit? }.
// `google: "true"`, `nearby: true` or `nearby: "true"` also mark web Search;
// `limit` (1…200) caps the cards; `radiusKm`, when sent, must be > 0 or the
// point is invalid. Answer: { ok: true, places: [... { ad?, score? }], dots,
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
import { anonClient } from "../_shared/core/auth.ts";
import { readGuestFamilyKeys } from "../_shared/places/place-taxonomy.ts";
import { decideNearby, wantsGoogleFill } from "../_shared/core/geo.ts";
import { type ListBody, listMapPlaces } from "../_shared/discovery/map-list.ts";

// Anonymous on purpose (MESITA-4208): the map shows the place's offers,
// so an anon token is never resolved into a user.
serveJson("consumer-places-list", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;

  // The anon client is the fallback only: the Map reads its cards through the
  // service role with the guest-visible filter (MESITA-6247, map-list.ts).
  const supabase = anonClient(ctx.env);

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

  return await listMapPlaces({ supabase }, { body, nearbyDecision, guestSupers });
});

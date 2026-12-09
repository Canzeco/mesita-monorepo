# The Map

The Search tab: `consumer-places-list`, `_shared/discovery/map-list.ts` and `_shared/discovery/area-pipeline.ts` (`selectMapPool`, `weaveMap`, `screenRadiusKm`). It ranks the Map feed, Map Organic + Map Inorganic ([Lanes and feeds](lanes-and-feeds.md)), with no Proximity. Nothing here calls Google or writes a row.

## Distance is a screen, never a sort

The screen radius gates; every ready Mesita place inside it ranks by its Map lane's score with Proximity left out (`signals.proximity` null).

- **The request.** `POST { google: true, lat, lng, bounds, familyKeys }` (a sent `minReviews`, `prefer` or `placesScope` is ignored). `bounds` is the **visible map**, so the zoom decides how wide the set is; `lat, lng` is the cross, the sight in the vertical middle of the clear map. A GET is 405; a POST without `google: true` or without a centre is 400 `web_search_only`.
- **The screen radius** R (`screenRadiusKm(bounds, cross)`): the distance from the cross to the **nearest** edge of the visible map, × 0.9 (`SCREEN_RING_INSET`, so the ring never touches the border), at least 0.05 km and with no ceiling (`nearbyBbox` spans every longitude once the circle reaches a pole or wraps the globe). Mesita's read is boxed to R and the Radius gate drops what lies past it. No bounds (no view yet, a view across the dateline) falls back to the camera centre inside a fixed 15 km (`NO_SCREEN_RADIUS_KM`).

## The rank is SQL, no row cap

One call to `map_rank_lanes` (STABLE, service role only), the bbox variant of `catalog_rank_lanes` with the same arithmetic ([The score](the-score.md)), ranks every ready place in the screen's box: `nearbyBbox` around the cross (west > east wraps the antimeridian), then the Radius gate (km from the cross ≤ R), the Family gate and the active check; ties by id.

- It takes the cross, R, the box, the gates, `p_config` `{organic, ad, premier1, premier2}` from the Map Organic and Map Inorganic rows, and `p_limit`, how deep each lane answers (`mapRankLimit`: 2 × the larger of `placesShown` and `dotsShown`, + 50, so the woven order's first `dotsShown` ids are what full lanes would give).
- It answers `{read, ranked, ids, inorganic, premier, points}`: `read`, the rows in the box before the Family and Radius gates; `ranked`, the places past them; each lane's first `p_limit` ids; the Pro and Max ids among them; and `points` (id → [lat, lng]) for the dots.
- TypeScript weaves the two lanes (`weaveMap`, the weave Home uses), reads cards only for the top `placesShown` and scores them for their `area` breakdown (Visiting hours read with the card and dropped after).
- The log line carries read, ranked/total, returned, chunks and missing. A failed rank is a 502 `places_read_failed` with pass 1, page 0; a failed card read, pass 2 with its chunk; both with a requestId.

## The answer

- **Pins and dots.** The top `map.placesShown` ("Most pins shown", 1–200, default 50) come back as pins with a carousel card. The ranked places after them, up to `map.dotsShown` in all ("Most marks shown (pins + dots)", 0–1000, default 200), come back as `dots`: id, lat, lng and `premier` (the row's paid tier), no card read. A dot has no label and no tap and is never in the carousel. At or under `placesShown` there are no dots; a dot that is the bar's anchored pick is dropped (it is card one and a pin). Zooming in reloads the smaller ring and its top ones become pins.
- The answer carries `radiusKm` and each place's `score` (gates, `signals {proximity, popularity}`, `selectedFactor`, `final`). The app drops any Google-only row, so pins and cards hold Mesita places alone.
- A load that leaves before its camera move lands (the first location fix, Locate, a Mesita place picked in the bar) sends the view the camera will show; a Location picked in the bar sends the area it fits.

## Reloads

The map reloads when it comes to rest, at most once every `map.reloadIdleSec` counted from the last reload (Admin "Reload after the map rests (s)", 0.5–10, two decimals, default 1.5), and only if the camera has moved at least `map.reloadMinViewportPct` of the last-reload screen ("Min map move to reload (% of screen)", 0–50, one decimal, default 15; 0 is any guest move). `consumer-places-list` sends both; the app clamps them the same way and falls back to 1.5 s and 15% (`apps/mobile/src/features/discovery/search-map.ts`). The share is the larger of a pan as a fraction of that view and a zoom that scales it; tiny pans accumulate against the last successful load. Only the guest's own moves reload; the camera moves only on an explicit ask.

## On screen

- **The search ring**: a screen-fixed dashed ring centred on the cross, its diameter 0.9 of the smaller side of the clear map (`RING_INSET`), so it always shows the area the next load searches. It pulses while a load is in flight; the map is not shaded.
- **The header floats on the map**: one search bar with Locate at its left end and AI at its right (Ask AI, Soon); under it one chip row of families. A chip picks its family alone, sent as `familyKeys`; the bar's results cover the chip row.
- **Colours** (the app's theme): every plain pin and dot is near-black, Premier `colors.mapPremier` (yellow-orange), all ringed white; the selected pin is purple `#7c3aed`; you-are-here is blue. Premier pins and dots are larger and stack above plain ones. Place names show from zoom 14 (`PIN_NAME_MIN_ZOOM`).

**History.** The operator's `map.radiusKm` retired when the radius became the screen's (MESITA-3086). Until MESITA-6206 (2026-12-08) every Map move walked up to 10,000 rows through PostgREST and ranked them in the Edge Function. The web Map went with `apps/web-consumer` (MESITA-6289).

# The Map

How `consumer-places-list` turns the visible map into ranked pins and dots. The request names the map's centre and its visible bounds; the server draws the largest circle that fits on screen, ranks every ready Mesita place inside it with the Map row of [the feed table](../discovery/lanes-and-feeds.md), puts the Premier slots in, and returns the top places as cards and the next ones as bare dots. Code: `supabase/supabase/functions/consumer-places-list/index.ts`, `_shared/discovery/map-list.ts` and `_shared/discovery/area-pipeline.ts` (`screenRadiusKm`, `selectMapPool`, `mapRankLanesArgs`), `feed-order.ts` (`orderFeed`). It calls no Google and writes no row.

## The request

`POST { google: true, lat, lng, bounds, familyKeys }`.

- `lat, lng` is **the cross**: the sight in the vertical middle of the clear map, the point the ring is drawn around.
- `bounds` is the **visible map**, so the zoom decides how wide the set is: a street close in, a city far out.
- `kind` (`premier` or `partner`), from the filter bar, keeps only those places, over the whole rank before the cut (`_shared/discovery/map-kind.ts`). Installed phone builds send `familyKeys`, which narrows the set through the Family gate. The guest picks no mode: the Map has its own row.
- A GET is 405. A POST without `google: true`, or without a valid centre, is 400 `web_search_only` (or `invalid_nearby` for a broken point). A sent `minReviews`, `prefer` or `placesScope` is ignored.
- The endpoint is open: signed-out visitors get the same answer.

## A picked city

The Map's rank is also how a picked city is ranked (MESITA-6912). On Search and the guest web's Discover a city pick sends the box around the city's circle, sized so R is the city's radius. Home's list of a picked city calls the same `map_rank_lanes` through `consumer-catalog-list` ([Home feed › A picked city](../discovery/home-feed.md#a-picked-city)). That list has its own row, **City**; Search and Discover read the Map row even over a city.

## The screen radius

**R** (`screenRadiusKm(bounds, cross)`) is the distance from the cross to the **nearest** edge of the visible map, × 0.9 (`SCREEN_RING_INSET`, so the ring never touches the border), and never under 0.05 km. It has no ceiling: however far out the guest zooms, the search is the ring they see; past a pole or around the globe the box spans every longitude (`nearbyBbox`). With no bounds (no view yet, or a view across the dateline) the server uses the centre inside a fixed 15 km (`NO_SCREEN_RADIUS_KM`).

R is a **gate**. The Map row starts with Distance 0, so inside the ring a place 200 m away and one at the edge compete on quality alone; above 0, distance from the centre orders them too.

## The rank

One call to `map_rank_lanes` (STABLE, service role only, no row cap), the boxed twin of Home's `catalog_rank_lanes` with the same arithmetic ([Discovery › The score](../discovery/the-score.md)):

1. Read every active, ready place in the box around the cross (west > east wraps the antimeridian).
2. Apply the Radius gate (distance from the cross ≤ R), the Family gate and the Active check.
3. Score each survivor with the Map row, and again × Premier for the slots. Ties break by id.
4. Answer `{read, ranked, ids, inorganic, premier, points}`: `read` is the rows in the box that are active, ready, open for business and in the asked families, before the Radius gate; `ranked` the places past them; `ids` by the score and `inorganic` by score × Premier, the first `p_limit` of each; the Premier ids among them; and `points` (id → lat, lng) for the dots.

`p_limit` (`mapRankLimit`) is 2 × the larger of Most pins shown and Most marks shown, plus 50, deep enough that the first marks are exactly what the full lists would give.

Then TypeScript puts the Premier slots in and applies the row's Temperature (`orderFeed`, the same as Home, with a seed that lasts a day, so a pan never reshuffles; it starts at 0), reads cards only for the top pins, and scores them for their breakdown. A Premier pin in a slot carries `ad: true`. Every pin in a slot counts against Most pins shown.

## The answer

`{ ok, places, dots, radiusKm, reloadIdleSec, reloadMinViewportPct }`.

- **places**: the top `map.placesShown` ("Most pins shown") as full cards, each with its `vouchers_up_to_pct` for the card's promo strip. While the score overlay is on (`general.showScores`), each also carries `score`: Proximity (null on the Map), Google, the final score, `selectedFactor` (the Premier factor), distance and the Premier boost.
- **dots**: the ranked places after the pins, up to `map.dotsShown` marks in all ("Most marks shown, pins + dots"): id, lat, lng and `premier` (the paid tier), no card read. At or under the pin count there are no dots.
- **radiusKm**: R, so the app can draw what was searched.
- **reloadIdleSec, reloadMinViewportPct**: the reload timing, because a client cannot read config ([On screen and reloads](on-screen.md)).

Pins and cards are Mesita places only; Google-only places never appear on the map.

## Errors and logs

- A failed rank is 502 `places_read_failed` with pass 1 and page 0; a failed card read is pass 2 with its chunk; both with a `requestId`. The database message is logged, never sent.
- One log line per request carries the radius (screen or fallback), `read`, ranked and total, returned, dots, chunks and `missing` (kept ids whose card did not come back). Every Map failure mode is a wrong set rather than an error, so this line is where to look.

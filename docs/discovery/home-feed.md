# The Home feed

Home's list of places is the **Catalog pipeline**: every ready Mesita place, ranked from one point as one list, **Places** ([One Home list](one-home-list.md)), or, when the guest picked a city, that city's circle ranked as the Map ranks it ([A picked city](#a-picked-city)), and re-shuffled on every reload so the guest keeps seeing new places. It is served by `consumer-catalog-list` to the phone and to mesita.ai, with the logic in `_shared/discovery/catalog-list.ts`, `catalog-request.ts`, `catalog-pool.ts` (`selectCatalogPool`, `selectCatalogFill`) and `area-score.ts`. It calls no Google and writes no row. The lanes and the weave are [Lanes and feeds](lanes-and-feeds.md); the score is [The score](the-score.md). How the phone draws the cards is [Mobile app › Home, Search and the place cards](../mobile-app/home-search-cards.md).

## What is ranked

- **No radius.** The whole Mesita catalog (ready, active, open for business, family-gated) is ranked in one run. Distance never cuts a place; it only lowers it.
- **Two modes**, each a feed of its Organic lane and its Inorganic lane. A chosen family narrows the mode (`familyKeys`, the Family gate pushed into the read). Ties break on distance, then id.
- **Every rank needs a point.** Home ranks from the device's location or a chosen place to look from. A guest with neither starts on a built-in pin, Distrito Tec (25.6514, −100.2895, a campus point, not a row in any table), so Home never waits on a location prompt. Where Home looks from, and how a guest changes it, is the apps' job: [Mobile app](../mobile-app/README.md) and [Guest web](../guest-web/README.md).
- The endpoint is open: a signed-out visitor gets the same list. A session only changes Home's likes preview, which hides likers the viewer has blocked ([Social](../social/README.md)).

## A rank

`POST { lat, lng, rankMode, familyKeys?, shuffleSeed?, seedLat?, seedLng?, seen?, seenV? }`. Any request without `fill` is a rank.

- `rankMode` is `nearby`, `popular` or `city` ([A picked city](#a-picked-city)); absent reads as `popular`. While Home is one list both rank with the Places lanes, so the two answers differ only in the first-screen pool below. Anything else is 400 `rank_mode_invalid`, before any read.
- No point is 400 `location_required`: a product rule, not a data limit.
- `shuffleSeed` is an integer 0 to 4,294,967,295, one per reload and mode; absent draws one, echoed as `seed`. Anything else is 400 `shuffle_seed_invalid`.
- `seedLat` and `seedLng` are the point the seed was made at; while the guest stays within 300 m of it, that point ranks, so small moves do not reshuffle the list.
- `radiusKm`, `bounds`, `google`, `unified`, `prefer` and `minReviews` are ignored.

The answer: `{ ok, location, rankMode, pageSize, total, order, adIds, laneOf, weaves, preShuffle, seed, updatedAt, showScores, places, summary }`.

- `order` is every ranked id (at most 1,000), each weave shuffled with its ad slots fixed; `adIds` are the ids in ad slots.
- `places` are the first page's cards. Each carries `area`, its score breakdown, in full only while the score overlay is on (otherwise cut to `{ familyKeys, source }`), and `ad: true` on a Premier place in an ad slot.
- `preShuffle` maps each first-page id to its rank before the shuffle, only while the overlay is on.
- `updatedAt` is the config row's stamp; when it changes, the apps drop their cached orders.

## A picked city

A city is not a point (Pato, 2026-12-14, MESITA-6912): measuring distance to a city's centre helps nobody, and Popular is not the algorithm for an area either. So a city is its centre and a circle that covers it, and Home ranks that circle with the Map's algorithm and the **Map and City** lanes (`map`, `mapPremier`, no Proximity). No new backend: the rank is the Map's own `map_rank_lanes`.

- `POST { lat, lng, rankMode: "city", radiusKm, familyKeys? }`: `lat, lng` is the city's centre, `radiusKm` its circle (1 to 100 km, else 400 `city_radius_invalid`). The circle comes from the apps' city list ([Mobile app](../mobile-app/home-search-cards.md#location)).
- `selectCityPool` (`catalog-pool.ts`) calls `map_rank_lanes` over the circle, as deep as the 1,000-id cap, weaves the two lanes with `weaveMap` and cuts on a weave boundary. **No shuffle**: the Map has no Temperature, so a reload gives the same order; `seen` and the seed are ignored.
- The cards are scored with no point, so no card carries a distance from the city's centre. A fill sends `rankMode: "city"` and its `laneOf` (`map`, `mapPremier`); it scores with those rows.
- The answer has the rank's shape with `location: { kind: "city", radiusKm }`; `weaves[0]`, the first page, is the Map and City Organic batch with its ad slots.

## A fill

As the guest nears the end of the list, the app sends `fill`: the next weave's ids from `order` (1 to 100 ids, with their `adIds` and `laneOf`). It gets only those cards back, read through the same gates and scored from the point the order was ranked at, never from a newer location. Nothing is ranked again on scroll. A fill never adds or removes an ad. Ids that have since closed or been gated drop out.

## Errors

- 400 for the request codes above and for a bad fill (`fill_invalid`); a bad fill is never retried.
- 502 `catalog_read_failed` with its `pass` (1 the SQL rank, 2 a card chunk), its page or chunk, and a `requestId`. The database message is logged, never sent.
- Every call is read-only and safe to retry.

## What each card carries

Besides the place, each card carries `vouchers_up_to_pct` (the best voucher bonus the place sells now, a whole percent, or null), `mesita_pay` (whether the place's account can take payments) and `offers`. These come from two batched reads per page, never one per card; a failed read answers null for the page. The card's Prepay preview names one voucher and its bonus, never an amount, chosen by the order the operator sets in Admin › Payments (`previewVoucherOf` in place-profile's `lib/offers.ts`). See [Offers](../offers/README.md) and [Vouchers](../vouchers/README.md).

## A new feed on every reload

**The server stores no feed.** Every rank is computed fresh from the point and the live config, then shuffled with the request's seed (`shuffleWeaves`, `cutAtWeave` in `pipeline-signals-weave.ts`):

1. Cut the order at 1,000 ids on a weave boundary (the first weave is always kept).
2. **The first-screen pool** (`POOL_WEAVES`: 1 weave for `nearby`, which the phone asks, 3 for `popular`) puts places this guest has not been shown first, then the seen ones, each group shuffled by the feed's Temperature. The Premier places (and old Max days) rotate evenly among the pool's ad slots.
3. Every later weave's organic places shuffle in place.

**Ad slots never move.**

- **Temperature** (`params.mix.temperature`, one per mode) is keyed noise on rank: each place's weight falls with its rank, and the noise is a hash of the seed and the place id, so the same seed gives the same list. 0 keeps the ranked order exactly; a small value keeps the order among unseen places; larger values mix the top; very large is close to random.
- **Seen** (`packages/place-profile/src/lib/home-seen.ts`, shared with the phone): the first 5 cards of the first page count as shown, once per reload. A rank sends the ids shown at least once, most recent first, at most 40, with `seenV: 2`. The list is kept only on the device (key `mesita.home-seen.v1`, at most 200 ids). A request without `seenV: 2` instead sinks ids shown 3 or more times to the end of the first page.
- **When the phone reloads** (`apps/mobile/shared/src/features/discovery/reload.ts`): a cold start, a pull-to-refresh, coming back after 30 minutes or more, or a move past 300 m. A remount, switching a chip back or retrying after an error keeps the order. A pull keeps the old list until the new first page arrives.

## Caching

**No Google content outlives its request**, under Google Maps Platform terms; Home calls no Google anyway. Supabase isolates shut down when their request ends (`EarlyDrop`), so an in-memory Edge Function cache almost never hits; the server keeps nothing between ranks.

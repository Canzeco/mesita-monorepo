# The Home feed (the Catalog pipeline)

Home's Places: `consumer-catalog-list`, `_shared/discovery/area-pipeline.ts` (`selectCatalogPool`, `selectCatalogFill`) and `_shared/discovery/area-score.ts` (`areaScore`, `rankArea`, `premierFactor`). Neither calls Google and nothing here writes a row. Ties break on distance, then id. Its lanes, feeds and the weave: [Lanes and feeds](lanes-and-feeds.md); the score: [The score](the-score.md).

## What is ranked

- **No radius.** The whole Mesita catalog (ready, active, family-gated) is ranked in one run. Distance never cuts a place, only lowers it.
- **Two modes**, **Nearby** · **Popular**, each a feed of its organic lane and its Inorganic lane. A chosen family narrows the mode (`familyKeys`, the Family gate pushed into the read).
- **Every rank needs a point.** Home ranks from the device's fix or a chosen saved pin. A guest with no fix and no chosen pin ranks from a built-in default pin, Distrito Tec (25.6514, -100.2895, the campus point; not a row in `saved_locations`). An anonymous profile starts on that pin even when the phone has a fix; Current location wins only after they tap it and a fix exists. A member who already has a fix, or a chosen pin, keeps that. So the location gate stays down.

## The request

A rank: `POST { lat, lng, rankMode: "nearby" | "popular", familyKeys?, shuffleSeed?, seedLat?, seedLng?, seen?, seenV? }`.

- `rankMode` absent ranks as Popular; anything else, the retired `family` included, is 400 `rank_mode_invalid` before any read.
- A rank with no point is 400 `location_required` ("send lat/lng: every rank needs a point"): a product rule, not a data limit.
- `shuffleSeed` is an integer 0…4,294,967,295, one per reload and mode; absent draws one, echoed as `seed`; anything else is 400 `shuffle_seed_invalid`. `seedLat`/`seedLng`, the point the seed was made at, ranks while the guest stays within 300 m of it.
- `radiusKm`, `bounds`, `google`, `prefer`, `minReviews` are ignored.

The answer: `{ ok, location, rankMode, pageSize, total, order, adIds, laneOf, weaves, preShuffle, seed, updatedAt, showScores, places, summary }`. `order` is every ranked id (at most 1,000), each weave shuffled with its ad slots fixed; `places` are the first page's cards, each with its `area` (the full breakdown, `familyKeys`, `gates`, `signals`, `final`, only while `general.showScores` is on; otherwise `areaForWire` cuts it to `{ familyKeys, source }`) and `ad: true` on a Pro or Max place in an ad slot; `preShuffle` is `{}` unless Show Scores is on; `updatedAt` is the config row's, and a change drops the app's cached orders.

**Fill by id.** As the guest nears the end of the list the app sends `fill`, the next weave's ids from `order` (1 to 100, with their `adIds` and `laneOf`), and gets only those cards back, read through the same gates and scored from the point the order was ranked at, never from a newer fix. A fill never adds or removes an ad. Nothing is ranked again on scroll; ids that are gone or gated are dropped. A bad fill is 400 `fill_invalid` and is never retried. A failed read is 502 `catalog_read_failed` with its `pass` (1 = the SQL rank, 2 = a card chunk) and a requestId; the PostgREST message is logged, never sent. Read-only, safe to retry.

Every card, rank or fill, carries `vouchers_up_to_pct` (the best bonus, a whole percent, among the vouchers the place sells now, or null), `mesita_pay` (whether the account can charge) and `offers`; two batched reads per page, never one per card, and a failed read answers null for the page. Every Prepay preview shows ONE voucher and says the word and its bonus, never an amount ("Prepay +50% Bonus"): the first in `cashback_defaults.preview_order` the place sells to this guest (Admin › Offers › Prepay preview), skipping the retired Welcome (`RETIRED_VOUCHERS`; history: until MESITA-6212 Welcome took Small's place). `previewVoucherOf` (place-profile `lib/offers.ts`) applies it.

## A new feed on every reload

**The server stores no feed**: every rank is computed fresh from the point and the live config.

- Per rank (`shuffleWeaves`, `cutAtWeave`): cut at 1,000 on a weave boundary (weave 0 always kept) → the **first-screen pool** (`POOL_WEAVES`: Nearby 1 weave, Popular 3) puts places this guest has not been shown first, then seen ones, each group shuffled by the feed's Temperature; the Premier places rotate uniformly among the pool's ad slots → every later weave's organic places shuffle in place. **Ad slots never move.**
- **Temperature** (`params.mix.temperature`, Nearby and Popular, 0–5, default 0.5 each): keyed Gumbel noise on rank (hash of seed and id). 0 = the merged order exactly; 0.1 keeps ranking order among unseen places; 0.5 mixes the top; 3+ ≈ random.
- **Seen** (`packages/place-profile/src/lib/home-seen.ts`, synced to the phone): the first 5 cards of page 1 count as shown, once per reload; a rank sends `seen`, shown at least once, most recent first, at most 40, with `seenV: 2`. Kept only on the device (key `mesita.home-seen.v1`, at most 200 ids). A request without `seenV: 2` sinks ids shown 3+ times to the end of page 1 instead.
- **Reload** on the phone (`apps/mobile/src/features/discovery/reload.ts`): a cold start, a pull-to-refresh, coming back after 30 minutes or more, or a move past 300 m. A remount, a chip switch back or an error retry keeps the order. A pull keeps the old list until the new first page arrives; a failed pull keeps it with "Couldn't refresh".
- The phone's Home has no Saved chip (saved places live in Me › Saved). A failed next page turns the footer into "Couldn't load more — try again". Distances from 9.95 km up read as whole kilometres.

## Chat's read

`areaMesitaPlaces`: every ready Mesita place inside a fixed 15 km box around the guest (`NO_SCREEN_RADIUS_KM`), walked by id, ranked with the Nearby Organic row (no Premier boost, no Inorganic lane), no Google floor, cut at Deep's limit. Without a location Proximity abstains and it ranks by Google alone.

## Caching

**No Google content outlives its request**; nothing caches it (Google Maps Platform terms). Every Supabase isolate shuts down when its request ends (`EarlyDrop`), so an in-memory Edge Function cache never fires.

**History.** Home was one list, Proximity × Google × Premier (MESITA-3041), then Ranking v2's lanes (MESITA-4454, 2026-11-19). The fill-by-id shape dates from MESITA-3057, the SQL rank with no row cap from MESITA-3059 (`catalog_rank`, replaced by `catalog_rank_lanes`). A new feed on every reload replaced the 10-minute pool cache (MESITA-5170, 2026-11-29). The web Home went with `apps/web-consumer` (MESITA-6289); the phone is the only guest app.

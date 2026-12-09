# F. Admin Discovery

Admin › Discovery is **one page, no subpages**: `/filters-config` in `apps/web-admin` (the prefix is frozen). Every retired subpage (Modes, Signals, Sources, Matrix, Catalog, Chat, modules, `/memo-config`) redirects here in one hop.

## The page

- Under the title sits a pinned **jump row**, the numbered-chip bar Multiple Places uses, one line that scrolls sideways: Scores · Lanes · Timing · Feeds · Map · Search bars · Social. One page-level line under it, "Config last saved" and the date, follows the shared stamp and moves whenever any card saves.
- **Seven cards**, in that order, then the FAQs ("How is a place's score worked out?" and the rest):
  - **Score overlay**: Home's temporary score tag on the photos on or off (`general.showScores`, default on; [The score](the-score.md)). It saves that key alone, never `requireActive`.
  - **Lanes**: one table, a row per lane ([Lanes and feeds](lanes-and-feeds.md)), the caption "Score = Premier × Google × Stars × Foursquare × Offers × Timing × Proximity". Columns: Batch size first, then Half distance (km), Distance exponent, Timing exponent, Google exponent, Stars exponent, Foursquare exponent, Premier exponent, Offers exponent, and an Effect column computed live from the row's own numbers. Under each lane's name: Organic or Inorganic and the feeds that read it. Locked cells read as muted text: the Map rows' distance (—), Organic Premier exponent 0, Home and Map Offers exponent 0; Buy Credits and Pay Bill say only Batch size is read. The Foursquare exponent's help says what it does: × (1 + Foursquare raw score ^ exponent), at most 2×, 1× with no score. On a phone the lane column stays pinned and the rest scrolls inside the card.
  - **Timing periods**: read only, the five periods Rush now averages ([The score](the-score.md) § Timing).
  - **Feeds**: "Batch sizes are in Lanes", then **Places between ads** (`params.mix.adEvery`, 0–10, 0 = no ads), then a table, one row per feed (Home Nearby, Home Popular, Map) with its lanes in grey ("Nearby Organic + Nearby Inorganic", Map "… · no distance"), a **First screen** strip (one square per slot, Nearby, Popular, Map and ad each a colour, drawn from the same numbers the server weaves with), **Per screen** ("20 · 10 ads") and **Temperature** on the two Home rows; a legend under it. When Places between ads exceeds a feed's organic batch that feed gets no ad slots, and a warning shows. Its **Map** section holds Most pins shown (`map.placesShown`) and Most marks shown, pins + dots (`map.dotsShown`).
  - **Map**: the reload timing only, "Reload after the map rests (s)" and "Min map move to reload (% of screen)" ([The Map](the-map.md)).
  - **Search bars** (anchor `#s-name`, frozen, `DISCOVERY_SEARCH_BARS_HREF`; Crenup, Multiple Places and Single Place link to it): the **Guest Search bar** group (Wait before searching, Max Autocomplete rows, Max Text Search rows, Show Locations, **Minimum Google**, **Popularity root**) and the **Admin & Business search** group (its row caps and Show results on an empty query), one Save writing both Name slices ([B. The Name pipeline](name-pipeline.md)). Admin links that explain why a place was refused read "Discovery's place rules" and land here.
  - **Social**, the last card: **Latest events shown** (`discovery_config.social.latestEvents`, 1–500, default 100), Home › Social's length, and the **Likes ranking** group (Half-life (hours), Follower cap, Followers when unknown) that orders the likes preview on Home cards. What they rank and their bounds: [The likes preview on Home](../social/likes-preview-on-home.md).
- Admin says **Inorganic lane**, never "ads lane"; the stored key stays `params.mix.adEvery`. Guests see every Pro or Max place marked "Promoted", in an ad slot or not.

## Saving

- The page reads the config once (`DiscoverySaveScope`) and every card shares that answer. Each card saves only its own slices (`updateDiscoveryConfig`, `BOX_SLICES`); no two cards share one, so one number has one editor: Lanes writes every recipe key, `batch` included; Feeds writes `params.mix` and the Map's pin counts; Map writes the reload timing.
- Every save keeps keys it does not know and sends the row's `updatedAt`; a stale save gets 409 `config_conflict`, "Config changed, reload". `admin-config-update` refuses a value outside its bounds before any write, naming the field and its range, and the card shows the server's message.
- A card with unsaved edits shows an "Unsaved" chip beside its title and "Unsaved changes" above Save; the browser asks before the page is closed or reloaded, and a click on a link that leaves the page asks too. Jumps within the page, new-tab clicks, the browser's Back and a programmatic router push are not guarded.
- Known limit: a number typed before a card finishes re-reading the config on load can be overwritten.

## The blob

`app_config.discovery_config` (keys `params` · `general` · `map` · `name` · `deep` · `chat` · `social`), read and written only through the `discovery` section of `admin-config-get` / `admin-config-update`. Clients never touch the DB.

- Both normalizers (`normalizeDiscoveryConfig` in `_shared/discovery/discovery-config.ts` and the admin `coerceConfig`) read every typed key with its default and its bounds, so a missing key reads its default and an out-of-range one reads clamped. Under `params` and `map` the typed keys are laid over the raw object, so a key this build does not know survives a read and a save.
- `params.recipes` and `params.mix` are what the Map, Home and Chat rank with. `params.popularity.root` is read by the Name floor only. The older `params.proximity`, `params.popularity.starsPower`, `params.shuffle.temperature`, `map.popularityRoot`, `map.catalogPageSize` and `params.mix.growthWeightCap` still load and change no ranking.
- `deep` and `chat` have no card: Deep's only caller is Chat and no guest reaches Chat yet; the server still reads them.
- pgTAP's "no dead app_config key survives" (`supabase/supabase/tests/database/schema_invariants.test.sql`) checks the row the migrations build in the test database, not the live row: no `filters`, `swipe`, `engines`, `weights`, `weightsByMode`, `slotting` or `catalog` at the top (`social` is live, the Social card writes it, so the check allows it, MESITA-6453), `params` holding only `popularity`, `proximity`, `shuffle`, `recipes` and `mix`, none of the `map` keys it lists (`supers`, `reloadMinKm`, `googleFill`, `proximityWeight`, `radiusKm` and others), and no `general.minReviews` or `name.*.supers`. A key a migration never stripped is not on its list (`map.selectedFactor`, `map.mesitaPopular`, `map.mesitaClosest`, `map.catalogPlacesShown` among them), and since a save keeps unknown keys under `params` and `map`, such a key can still sit on the live row.

## Not Discovery

**Configurations › Atlas** holds family membership; there are no Families switches, every guest family is on (the category gate is the Google type map, `primaryTypeClearsMapTypes` in `_shared/discovery/map-engine.ts`). **Configurations › Creation** holds the Create-on-open switches. Premier prices are Admin › Pricing's.

**History.** The page was four pipeline boxes (Admin Name, Consumer Name, Consumer Map, Consumer Catalog) until Ranking v2 (MESITA-4454, 2026-11-19); numbers first since MESITA-4694; Ranking and Mixing became Lanes and Feeds (MESITA-5151, 2026-11-28); Batch size moved into Lanes (MESITA-5262) and the pin counts into Feeds › Map (MESITA-5276, 2026-11-30).

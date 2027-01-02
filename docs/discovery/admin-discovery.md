# Admin Discovery

Admin › Discovery is the one page where the operator tunes how places are found: the feed table, the Map and the search bars. It lives at `/filters-config` in `apps/web-admin` (the path is frozen; older subpage addresses such as `/filters-config/modes` or `/filters-config/chat` redirect here). Everything it edits is one JSON blob, `app_config.discovery_config`, read and written only through Edge Functions. Numbers are live tunables: this page explains what each control does, and the console shows the values.

## The page

Under the title sits a pinned **jump row** (`JumpRow.tsx`), one line of numbered chips that scrolls sideways: Feeds · Map · Search bars · FAQs. Then three cards in that order, each its own file beside `PipelineBoxes.tsx` (`FeedsBox.tsx`, `MapDisplayBox.tsx`, `SearchbarsBox.tsx`), which keeps the pieces they share (the page's save scope, the groups), then the FAQs (`faqs.tsx`, "How is a place's score worked out?" and the rest). No card explains itself at length: what the cards' "How it works" folds said is FAQs too, each question opening with its card's name (Pato, 2026-12-18, MESITA-7414).

1. **Feeds**: one table, a row per list ([The feed table](lanes-and-feeds.md)): Proximity, Map, City, Credits and Pay, each with a small line saying where a guest sees it. Eleven columns, the same on every row, each with its range under its name: Half Distance (km), Distance Exponent, Timing Exponent, Google Exponent, Google Stars Exponent, Foursquare Exponent, Commerce Factor, Premier Factor, Premier Every, Mixing Temperature and Batch Size (full names, Pato, 2026-12-18, MESITA-7448). Every cell is an editable box and every one acts; under the table one line says 0 turns a number off. On a phone the feed column stays pinned and the rest scrolls inside the card. It replaced the Lanes card and the old Feeds card (MESITA-7432).
2. **Map**: how many places the Search map marks, **Most pins shown** (`map.placesShown`) and **Most marks shown**, pins plus dots (`map.dotsShown`), then the reload timing, "Reload after the map rests (s)" (`map.reloadIdleSec`) and "Min map move to reload (% of screen)" (`map.reloadMinViewportPct`); see [Map › On screen](../map/on-screen.md).
3. **Search bars** (anchor `#s-name`, frozen as `DISCOVERY_SEARCH_BARS_HREF`; other admin pages link to it as "Discovery's place rules"): one number, **Wait before searching** (`name.idleSec`), the guest bar's. The row caps, the guest's locations and places on an empty Business search are obvious, so they have no control (Pato, 2026-12-18, MESITA-7448): the stored `discovery_config.name` values keep applying (guest 5 + 5 rows, Business 10 + 10, both switches on). See [Search](../search/README.md). No card sets a minimum: Mesita has none (MESITA-7415).

The **Score overlay** card left the page (MESITA-7319): `general.showScores` stays on the stored config (off in production, off when missing; [The score › Reading a score](the-score.md#reading-a-score)) and nothing in the console writes it.

The five periods Rush now averages have no card: they are fixed in code, and the FAQ "How does Timing work?" explains them ([The score › Timing](the-score.md#timing)).

## Saving

- The page reads the config once (`DiscoverySaveScope`) and every card shares that answer. The page has one Save ([Settings](../admins/configurations.md#how-every-configuration-page-works)); it writes each changed card in turn, and each sends only its own slices (`updateDiscoveryConfig` in `actions.ts`, `BOX_SLICES` in `PipelineBoxes.tsx`, `laySlices` in `catalog-slices.ts`), laid over a fresh read of the live blob, so no two cards share a number and no card erases another's keys: Feeds writes the whole table (`params.feeds`); Map writes its four `map` keys.
- **Conflicts.** Every save sends `expectedUpdatedAt`, the stamp the page loaded. The stamp is the whole `app_config` row's, so another page's save moves it too. When the fresh read shows a newer stamp but this card's own slices still read as loaded, nobody touched them and the save goes ahead on the fresh stamp. Otherwise the server refuses with 409 `config_conflict` and the card says "Config changed, reload".
- **Bounds.** Each box holds its range. `admin-config-update` stores every number clamped. A save also checks that the answer carries what was written, so an older server build that dropped a key is caught.
- **Unsaved edits** are the page's one Save bar's, as on every settings page.

## The blob

`app_config.discovery_config` has four keys: `params` · `general` · `map` · `name`, and two parked ones. A stored `social` from before MESITA-8234 is ignored and leaves the row at the next save ([its last values](../future/social.md#the-feeds-numbers)). It is read and written only through the `discovery` section of `admin-config-get` and `admin-config-update`; no client touches the database.

- **Normalizing.** `normalizeDiscoveryConfig` (`_shared/discovery/discovery-config.ts`, which keeps `general`; each other key has its own module beside it: `params` in `discovery-feed-params.ts`, `map` in `discovery-map-config.ts`, `name` in `discovery-name-config.ts`) and the admin's `coerceConfig` (`filters-config/catalog.ts`; the feed table's in `catalog-feeds.ts` beside it) read every typed key with its default and bounds: a missing key reads its default, an out-of-range one reads clamped. Under `params` and `map` the typed keys are laid over the raw object, so a key this build does not know survives a read and a save. A failed config read serves the defaults with the score overlay off.
- **What ranks.** `params.feeds` is what every list ranks with.
- **The old numbers.** `params.recipes` and `params.mix` are gone: no card, no reader and, since MESITA-7917, no stored copy ([The feed table › What it replaced](lanes-and-feeds.md#what-it-replaced)).
- **Parked: `chat` and `deep`.** The removed chat Memo's settings ([Gone for good](../operations/gone.md)). Nothing reads them and no page shows them; a save writes the stored ones back as they are (`PARKED_DISCOVERY_KEYS`).
- **Dead keys.** pgTAP's "no dead app_config key survives" (`supabase/supabase/tests/database/schema_invariants.test.sql`) checks the row the migrations build in the test database, not the live row. It refuses retired top-level keys (`filters`, `swipe`, `engines`, `weights`, `weightsByMode`, `slotting`, `catalog`), anything under `params` other than `proximity`, `shuffle` and `feeds`, a list of retired `map` keys (the old minimums among them), `name.popularityFloor`, `general.minReviews` and `name.*.supers`. Because unknown keys under `params` and `map` survive a save, a retired key no migration stripped (such as `map.selectedFactor`) can still sit on the live row.

## Not here

Family membership is Settings › Places › Categories ([Families](../families/README.md)); there are no family switches, every guest family is always on. The Create-on-open switches are Settings › Places › Creation ([Creation](../creation/README.md)). Premier prices are Admin › Pricing ([Pricing](../pricing/README.md)). Per-caller limits on Google calls are Admin › Limits ([Admins](../admins/README.md)).

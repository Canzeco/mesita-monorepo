# Lanes and feeds

A **lane** is one recipe row: the numbers in one score. A **feed** is what a guest sees: one organic lane and its Inorganic lane woven by their batches. Code: `_shared/discovery/discovery-config.ts` (`params.recipes`, `DEFAULT_RECIPES`, `RECIPE_BOUNDS`, `recipeFor`), `_shared/discovery/discovery-feeds.ts` (`FEEDS`, `perWeave`, with an admin twin pinned equal by `discovery-surface.contract.test.ts`) and `_shared/discovery/pipeline-signals.ts` (`weaveLanes`). The score each lane computes is [The score](the-score.md); the operator edits both in [Admin › Discovery](admin-discovery.md).

## The eight lanes

`discovery_config.params.recipes`, each `{halfKm, distanceExp, timingExp, googleExp, starsExp, foursquareExponent, premierExp, offersExp, batch}`. The names are labels only: a stored key keeps `Premier` because renaming a key resets live config.

| Lane | Key | Read by |
|---|---|---|
| Nearby Organic | `nearby` | Home Nearby, Chat's read |
| Nearby Inorganic | `nearbyPremier` | Home Nearby's ad slots |
| Popular Organic | `popular` | Home Popular, a request with no mode, the place Scores card |
| Popular Inorganic | `popularPremier` | Home Popular's ad slots |
| Map Organic | `map` | the Map |
| Map Inorganic | `mapPremier` | the Map's ad slots |
| Buy Credits Inorganic | `credits` | the Buy Credits list (batch only) |
| Pay Bill Inorganic | `pay` | the Pay Bill list (batch only) |

**Defaults** (`DEFAULT_RECIPES`): every lane Stars exponent 12. Nearby Organic: half 0.5 km, distance exponent 4, Timing 4, Google 0.33, Foursquare 20, Premier 0, batch 10. Popular Organic and Map Organic: half 5 km, exponent 2, Timing 0.5, Google 0.33, Foursquare 20, Premier 0, batch 10. Each Inorganic lane: half 5 km, exponent 4, Google 0.17, Foursquare 0.5, Premier 2, batch 10, Timing as its organic lane. Buy Credits and Pay Bill: half 2 km, exponent 2, Timing 0, Google 0.33, Foursquare 20, Premier 0.2, Offers 1, batch 20. A missing row reads its default (until a `credits` row is saved, it reads `pay`). Live values are in the console.

**Bounds** (`RECIPE_BOUNDS`): Half distance 0.1–100 km · Distance exponent 0–10 · Timing exponent 0–10 (two decimals) · Google exponent 0–1 · Stars exponent 0–20 · Foursquare exponent 0–40 · Premier exponent 0–2 · Offers exponent 0–2 · Batch size 1–50 (`LANE_BATCH_MAX`, so a weave stays within one 100-id fill). A stored value outside a bound reads clamped.

**Locked values.** Organic lanes read Premier exponent 0 whatever is stored. Home and Map lanes keep Offers exponent 0. The Map lanes read no Proximity (`withoutDistance`): Admin shows — for their Half distance and Distance exponent. Buy Credits and Pay Bill rank by credit (Pay Bill: places holding the guest's credit first; Buy Credits: places selling a voucher first), then nearest, then name, never by a score: only their Batch size is read.

**Which lane a caller reads** (`recipeFor`): nearby → Nearby Organic and Nearby Inorganic; popular, or no mode → Popular Organic and Popular Inorganic; map → Map Organic and Map Inorganic. Chat ranks its Area read with Nearby Organic (no Premier boost, no Inorganic lane).

## Organic and Inorganic

- **Organic**: every gated place, scored by its lane's formula alone (Premier exponent 0).
- **Inorganic**: every gated place too, with no floor. The lane's own score, premierFactor^Premier exponent included, puts Pro and Max first, then the nearest and most popular; a far one is lowered, never cut.
- `catalog_rank_lanes` answers `inorganic` (every place, the lane's order) and `premier` (its Pro and Max ids). Only a Pro or Max place in an ad slot carries `ad: true` (the ad counters and the score overlay read it). A place with no plan in an ad slot is in `laneOf` under its Inorganic row, scores with it, and shows as a plain card.
- Every Pro or Max place is marked **Promoted** wherever it shows, in an ad slot or not (MESITA-6389). On `PremierBadge`, an ad slot wears the seal in blue (`ad`), a Pro or Max place in an organic slot the red one; the word is the same.

## The three feeds

`FEEDS`:

- **Home Nearby** = Nearby Organic + Nearby Inorganic.
- **Home Popular** = Popular Organic + Popular Inorganic.
- **Map** = Map Organic + Map Inorganic, no Proximity in the score (distance is the screen circle).

A family chip narrows the chosen feed (Family gate). Buy Credits and Pay Bill are lanes, not feeds: nothing weaves them.

## The weave

- A **weave** takes the next batch of the organic lane and puts one Inorganic place after every `params.mix.adEvery` organic places ("Places between ads", 0–10, default 1; 0 = no ads), at most the Inorganic lane's batch per weave (`weaveLanes`). A place already woven is skipped, so it appears once; because every place is in both lanes, a Pro or Max place that is also an organic winner sits in its organic slot.
- When `adEvery` is larger than the organic batch, that feed's weave has no ad slot; Admin warns. A screen with no more places than the organic batch has no ad slots.
- Weaves repeat until the organic lane runs out, under the 1,000-id cap (`CATALOG_ORDER_CAP`; `summary.capped` says when the tail was cut, `summary.total` stays the full count). There is no feed size.
- **Every page is one weave.** The first weave is the first page (`pageSize` in the answer); the app fills `order` one `weaves` entry at a time, so each page is the lanes' batches woven, and the Add a place row closes each weave.
- The rank answers `laneOf` (id → lane row) and `weaves`; a fill sends its ids' `laneOf` back so each card scores with its own lane's row and carries `lane`.
- **SQL.** One `catalog_rank_lanes` call per Home rank (STABLE, service role only, no row cap), the organic lane with its Inorganic lane: `p_config` = `{organic, ad, premier1, premier2}`, `organic` and `ad` each `{halfKm, distanceExp, googleExp, starsExp, premierExp, foursquareExponent, offersExp, timingExp}` from the code. The Map's twin is `map_rank_lanes` ([The Map](the-map.md)). TypeScript weaves; SQL owns the arithmetic.

**History.** The lanes went from one list (MESITA-3041) to twelve lanes with Ranking v2 (MESITA-4454, MESITA-5030, 2026-11-19/26), four (MESITA-5176), seven with the Map's own pair (MESITA-5202) and eight when Pay split into Buy Credits and Pay Bill (MESITA-5312, 2026-11-30). Home Family and the `family` rank mode were removed by MESITA-5181 (2026-11-29). Until MESITA-5150 (2026-11-28) the Inorganic lane held only Pro and Max places.

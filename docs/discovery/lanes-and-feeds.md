# Lanes and feeds

A **lane** is one recipe row: the exponents and batch size that one ranking uses in [the score](the-score.md). A **feed** is what a guest sees: an Organic lane and an Inorganic lane woven together, so that ad slots appear at a fixed rhythm among the organic places. There are ten lanes and four feeds; while Home is one list (below) six lanes and two feeds are in use. Code: `_shared/discovery/discovery-config.ts` (`params.recipes`, `DEFAULT_RECIPES`, `RECIPE_BOUNDS`, `recipeFor`), `_shared/discovery/discovery-feeds.ts` (`FEEDS`, with an admin twin pinned equal by `discovery-surface.contract.test.ts`) and `_shared/discovery/pipeline-signals.ts` (`weaveLanes`). The operator edits them in [Admin Discovery](admin-discovery.md).

## The ten lanes

Each lane is stored in `discovery_config.params.recipes` as `{halfKm, distanceExp, timingExp, googleExp, starsExp, foursquareExponent, premierExp, offersExp, batch}`. The admin names are labels only; the stored keys of the Inorganic lanes still end in `Premier`, because renaming a stored key resets live config. For the same reason the Payments exponent is stored as `offersExp`.

| Lane | Stored key | Read by |
|---|---|---|
| Places Organic | `places` | Home's list from a point, whatever mode is asked; the Chat Agent's area read; the place's Scores card |
| Places Inorganic | `placesPremier` | the ad slots of Home's list from a point |
| Nearby Organic | `nearby` | nothing while Home is one list |
| Nearby Inorganic | `nearbyPremier` | nothing while Home is one list |
| Popular Organic | `popular` | nothing while Home is one list |
| Popular Inorganic | `popularPremier` | nothing while Home is one list |
| Map and City Organic | `map` | the Map; a picked city's Home list |
| Map and City Inorganic | `mapPremier` | the Map's and a picked city's ad slots |
| Buy Credits Inorganic | `credits` | the Buy Credits list |
| Pay Bill Inorganic | `pay` | the Pay Bill list |

**Defaults and live values.** Defaults live in `DEFAULT_RECIPES`; live values live in the console. A missing row reads its default; a stored config with no `credits` row reads the `pay` row for it, and one with no Places rows reads the defaults for both. The shape: Places Organic is half at 3 km on Distance exponent 2 with Timing 2, so good places around the guest lead and an open place beats a closed one. Map and City Organic has no distance and light Timing, so quality leads. Every Inorganic lane carries a positive Premier exponent and a softer Google exponent, so the plan and distance decide its order. The two payment lanes start close and steep with a strong Payments exponent, so a nearby place that sells more leads.

**Bounds** (`RECIPE_BOUNDS`) cap every number; a stored value outside a bound reads clamped, and the admin save refuses it. The batch size is at most `LANE_BATCH_MAX` = 50, so one weave stays within one 100-id fill.

**Locked values.** Whatever is stored, the code reads:

- Premier exponent 0 on the Organic lanes (`isOrganicRow`), so a plan never moves an organic list.
- Payments exponent 0 on every Home and Map lane (`offersOpen`).
- No Proximity on the Map lanes (`withoutDistance`): the admin shows a dash for their Half distance and Distance exponent.
- On Buy Credits and Pay Bill, only Half distance, Distance exponent, Premier exponent, Payments exponent and the batch size (`isPaymentRow`, `PAYMENT_ROW_FIELDS`). Their Google, Google Stars, Foursquare and Timing numbers are never read, and the admin shows a dash for them.

**Which lanes a caller reads** (`recipeFor`): `map` reads Map and City Organic and Map and City Inorganic with Proximity removed; Home's `city` rank and a city fill read them too (MESITA-6912: a picked city is its circle, ranked as the Map ranks, [Home feed › A picked city](home-feed.md#a-picked-city)). Every other read (`nearby`, `popular` or no mode) is Places Organic and Places Inorganic while Home is one list. The Chat Agent reads the organic lane alone (no Premier boost, no Inorganic lane).

## The two payment lanes

Buy Credits and Pay Bill are each one Inorganic lane with no Organic partner. Each page is one list of every active place, read a batch at a time (`consumer-pay-places-list`, `listPayPlaces` in `_shared/bills/pay-places-read.ts`). TypeScript orders it; no SQL rank is called.

**Score = Premier × Payments × Proximity** (`paymentLaneScore`). Premier and Proximity are the same parts as in [the score](the-score.md); Payments is (1 + payment points)^Payments exponent.

**Starting values** on both rows (Pato, 2026-12-14): Half distance 0.5 km and Distance exponent 5, like the Nearby lanes; Payments exponent 10; Premier exponent 0, so Premier is × 1 and only distance and Payments act at the start (the box stays editable). At 10, a place that sells one thing is × 1,024 and one that sells all three × 1,048,576, against × 1 for a place that sells nothing: each list is in effect ordered by how much a place sells first, then by distance. The Payments exponent runs 0 to 10.

The order of a page (`orderForDoor` in `_shared/bills/pay-places.ts`):

1. On Pay Bill only, places where Pay Bill is on come before places where it is off.
2. Places where this guest already holds credit come first.
3. The score, highest first.
4. Ties keep the nearest place first, then the name.

With no location, Proximity is left out and the rest of the score still orders the list. The phone's in-list search and older builds ask with no page; they get every place nearest first, unscored. See [Pay bill](../pay-bill/README.md) and [Vouchers](../vouchers/README.md).

## Organic and Inorganic

- **Organic**: every gated place, scored by its lane with the Premier exponent at 0.
- **Inorganic**: every gated place too, with no floor. The lane's own score, Premier boost included, puts Pro and Max first, then the nearest and most popular; a far place is lowered, never cut.
- The SQL rank answers `inorganic` (every place, in the lane's order) and `premier` (the Pro and Max ids). Only a Pro or Max place in an ad slot carries `ad: true`, which drives the ad counters (`consumer-premier-ad-record`) and the blue seal. A place with no plan can land in an ad slot; it scores with the Inorganic row (`laneOf` says so) and shows as a plain card.
- Every Pro or Max place reads **Promoted** wherever it shows, in an ad slot or not. On `PremierBadge` an ad slot wears the seal in blue and an organic slot in red; the word is the same.

## Home is one list

Pato, 2026-12-14 (MESITA-6958): with few places, Nearby and Popular showed nearly the same cards, so Home is Places · Social for a point as it already was for a city. Two switches hold that, and they move together:

- `HOME_SPLIT` in `_shared/discovery/discovery-feeds.ts` (and its admin twin). False: every Home rank weaves the feed **Home Places**, and reads Nearby's Temperature. `LIVE_FEED_KEYS` lists the feeds in use and `isIdleLane` the rows nothing reads; the admin shows only the rest.
- `SPLIT_POINT_BAR` in `apps/mobile/src/features/discovery/families.ts`. False: the phone's bar for a point is Places · Social.

The four idle rows are never edited, renamed or dropped: the Lanes table hides them, and every Lanes save sends them back as stored. Setting both switches to true brings Nearby · Popular · Social back with the numbers below still live.

**Places starting values** (Pato, 2026-12-14; reasoned from the formula, not measured on live places):

| Lane | Batch | Half distance | Distance exp | Timing | Google | Stars | Foursquare | Premier |
|---|---|---|---|---|---|---|---|---|
| Places Organic | 10 | 3 km | 2 | 2 | 0.33 | 2 | 20 | 0 (locked) |
| Places Inorganic | 10 | 3 km | 2 | 2 | 0.2 | 2 | 10 | 2 |

At 3 km and exponent 2 a place keeps 90% of its score at 1 km, 50% at 3 km, 20% at 6 km and 8% at 10 km: a place about five times better still wins from 6 km. Exponent 2 has no cliff, so a guest far from every place gets them in quality order. Timing 2 makes a typical open place worth about 3.4 times a closed one (4 is 12 times, 0.5 is 1.4 times). To tune: Half distance first (2 if far places lead too often, 5 if the list is too local); a walking city wants about 1.5 km and a spread-out one about 5, but the number is one for every city.

### The split-bar values

The numbers live in Admin on 2026-12-14, when the bar was Nearby · Popular · Social. They took long to find; keep them.

| Lane (stored key) | Batch | Half km | Distance exp | Timing | Google | Stars | Foursquare | Premier | Payments |
|---|---|---|---|---|---|---|---|---|---|
| Nearby Organic (`nearby`) | 5 | 0.5 | 5 | 4 | 0.33 | 2 | 20 | 0 | 0 |
| Nearby Inorganic (`nearbyPremier`) | 5 | 0.5 | 5 | 4 | 0.2 | 2 | 10 | 2 | 0 |
| Popular Organic (`popular`) | 10 | 10 | 3 | 0.5 | 0.33 | 2 | 20 | 0 | 0 |
| Popular Inorganic (`popularPremier`) | 10 | 10 | 3 | 0.5 | 0.2 | 2 | 10 | 2 | 0 |
| Map and City Organic (`map`) | 50 | none | none | 0.5 | 0.33 | 2 | 20 | 0 | 0 |
| Map and City Inorganic (`mapPremier`) | 50 | none | none | 0.5 | 0.2 | 2 | 10 | 2 | 0 |
| Buy Credits Inorganic (`credits`) | 20 | 0.5 | 5 | none | none | none | none | 0 | 10 |
| Pay Bill Inorganic (`pay`) | 20 | 0.5 | 5 | none | none | none | none | 0 | 10 |

## The four feeds

`FEEDS`:

- **Home Places** = Places Organic + Places Inorganic: Home's list from a point.
- **Home Nearby** = Nearby Organic + Nearby Inorganic, and **Home Popular** = Popular Organic + Popular Inorganic: defined, woven by nothing while Home is one list.
- **Map** = Map and City Organic + Map and City Inorganic, with no Proximity in the score (the ring on screen is the distance). A picked city is ranked the same way over its circle, on Home as on the Map (MESITA-6912).

A family chip narrows the chosen feed through the Family gate; it is not a lane of its own. Buy Credits and Pay Bill are lanes but not feeds: nothing weaves them ([the two payment lanes](#the-two-payment-lanes)).

## The weave

- **One weave** takes the next batch of the Organic lane and puts one Inorganic place after every `params.mix.adEvery` organic places ("Places between ads"; 0 means no ads), up to the Inorganic lane's batch (`weaveLanes`).
- **A place appears once.** A place already woven is skipped. Because every place is in both lanes, a Pro or Max place that also wins organically sits in its organic slot.
- When "Places between ads" is larger than the organic batch, that feed gets no ad slots, and the admin warns. A screen with no more places than the organic batch has no ad slots.
- **Weaves repeat** until the Organic lane runs out, under the 1,000-id cap (`CATALOG_ORDER_CAP`). `summary.capped` says when the tail was cut and `summary.total` keeps the full count. There is no feed size.
- **One weave is one page.** The first weave is Home's first page (`pageSize` in the answer). The app then fills `order` one entry of `weaves` at a time, so every page is the lanes' batches woven; a banner (Your place beside Referrals) closes each weave.
- The rank answers `laneOf` (id → lane) and `weaves` (each weave's length). A fill sends its ids' `laneOf` back, so each card scores with its own lane's row and carries `lane`.

## SQL and TypeScript

Home makes one `catalog_rank_lanes` call per rank (STABLE, service role only, no row cap) for the chosen mode's Organic and Inorganic lanes: `p_config` = `{organic, ad, premier1, premier2}`, where `organic` and `ad` each carry the row's numbers from the code. The Map's twin is `map_rank_lanes` ([The Map](../map/the-map.md)). SQL owns the arithmetic; TypeScript weaves and shuffles.

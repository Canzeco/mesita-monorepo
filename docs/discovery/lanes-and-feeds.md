# The feed table

A **feed** is one list a guest sees, and one row of eleven numbers (Pato, 2026-12-18, MESITA-7432). Every feed runs the same rules with its own row: score each place, put a Premier slot after every few places, cut pages, shuffle a little. Nothing is shared between rows and no number is locked: 0 turns a factor off. The operator edits the rows in [Admin Discovery](admin-discovery.md). Code, in `_shared/discovery/`: `discovery-feeds.ts` (`FEEDS`, with an admin twin pinned equal by `discovery-surface.contract.test.ts`), `discovery-feed-params.ts` (`params.feeds`, `DEFAULT_FEEDS`, `FEED_BOUNDS`, `normalizeSignalParams`, `feedRow`, `feedRecipe`) and `feed-order.ts` (`orderFeed`).

## The five feeds

| Feed (stored key) | Where | Ranked by |
|---|---|---|
| Proximity (`proximity`) | Home, from the guest's location; the Chat Agent's area read and a place's Scores card read its numbers, with no slots and no shuffle | `catalog_rank_lanes` |
| Map (`map`) | the Search map: the places inside the screen's circle | `map_rank_lanes` |
| City (`city`) | Home with a city picked: the places inside the city's circle | `map_rank_lanes` |
| Credits (`credits`) | Buy Credits and Gift Credits | TypeScript |
| Pay (`pay`) | Pay Bill | TypeScript |

A family chip narrows a feed through the Family gate; it is not a feed of its own.

## The eleven numbers

The starting values, Pato's table; the live ones are in the console.

| Number (stored key) | Proximity | Map | City | Credits | Pay | Bounds |
|---|---|---|---|---|---|---|
| Half Distance in km (`halfKm`) | 3 | 3 | 3 | 0.5 | 0.5 | 0.1–100 |
| Distance Exponent (`distance`) | 2 | 0 | 0 | 5 | 5 | 0–10 |
| Timing Exponent (`timing`) | 2 | 0.5 | 0.5 | 0 | 0 | 0–10 |
| Google Exponent (`google`) | 0.33 | 0.33 | 0.33 | 0 | 0 | 0–1 |
| Google Stars Exponent (`googleStars`) | 2 | 2 | 2 | 2 | 2 | 0–5 |
| Foursquare Exponent (`foursquare`) | 20 | 20 | 20 | 0 | 0 | 0–40 |
| Commerce Factor (`commerce`) | 0 | 0 | 0 | 5 | 10 | 0–10 |
| Premier Factor (`premier`) | 2 | 2 | 2 | 1 | 1 | 1–10 |
| Premier Every (`premierEvery`) | 1 | 1 | 1 | 0 | 0 | 0–10 |
| Mixing Temperature (`temperature`) | 0.5 | 0 | 0 | 0 | 0 | 0–5 |
| Batch Size (`batch`) | 20 | 20 | 20 | 20 | 20 | 1–200 |

- The Distance, Timing, Google and Foursquare Exponents are the powers in [the score](the-score.md); Commerce Factor multiplies the commerce points. **0 is off**: the factor is 1 for every place. Half Distance counts only while Distance Exponent is above 0.
- A missing row or number reads its default; a number outside its bounds reads clamped. Batch Size stops at 200 (Pato, 2026-12-18, MESITA-7448), the most ids one fill takes, so a page is always one fill.
- Google Stars Exponent is the power of stars inside Google. It starts at 2 on every feed and was fixed in code until MESITA-7448.
- **Why these.** At 3 km and Distance 2 a place keeps 90% of its score at 1 km, 50% at 3 km, 20% at 6 km and 8% at 10 km, so a place about five times better still wins from 6 km. The Map and a city start with no distance and light Timing, so quality leads. Credits and Pay start close and steep with Commerce on, so a nearby place that offers more leads; guests often pay right before closing, so Timing starts off there. These were reasoned from the formula, not measured on live places.

## Premier slots

A regular spot never counts Premier. After every **Premier Every** regular places comes one slot (`weaveFeed` in `pipeline-signals-weave.ts`), and the rhythm runs through the whole list, across pages.

- The slot takes the best place left by score × **Premier Factor**, where only a Premier place gets the multiplier (`premierFactorOf`; old Max days count as Premier).
- When a regular place wins that comparison, the slot goes to the next regular place, so no slot is empty and a weak Premier place is not forced in.
- When only Premier places are left, they take the slots in order. A place appears once: a Premier place that already earned a regular spot keeps it.
- Premier Every 0, or Premier Factor 1, is no slots.
- Only a Premier place in a slot carries `ad: true`, which drives the ad counters (`consumer-premier-ad-record`) and the blue seal. Every Premier place reads **Premier** wherever it shows; on `PremierBadge` a slot wears the seal in blue and a regular spot in red.

## Pages and Temperature

- **A page is Batch Size places**, slots included; the last one is shorter. Home fills one page at a time; Credits and Pay answer one page per request. The Map draws Most pins shown and Most marks shown instead ([Admin Discovery](admin-discovery.md)), so there Batch Size is only the group Mixing Temperature shuffles within.
- **Mixing Temperature** shuffles each page in place after the slots are in (`shuffleWeaves`): regular places among the regular positions, Premier places among the slots. It is keyed noise on rank, weight 1 ÷ position^(1/T), from a hash of the seed and the place id, so one seed gives one list. 0 keeps the order exactly, 0.1 moves little, 0.5 mixes the top, 3 or more is close to random.
- **The seed.** Home's is new on every reload, and on the first page the places this guest has been shown go last, whatever the Temperature ([The Home feed](home-feed.md#a-new-feed-on-every-reload)). The Map, Credits and Pay use a seed that lasts one day (`daySeed`), so a pan or the next page never reshuffles what the guest is looking at.
- The order stops at 1,000 ids on Home (`CATALOG_ORDER_CAP`), cut on a page boundary.

## The two money lists

Credits and Pay list every active place, a page at a time (`consumer-pay-places-list`, `listPayPlaces` in `_shared/bills/pay-places-read.ts`). The order (`orderForDoor` in `_shared/bills/pay-places.ts`):

1. The guest's own places come first, nearest first, then by name (Pato, 2026-12-28, MESITA-8099). Whose they are is the one rule of [A guest's own places](../functions/my-places.md). No score, slot or Temperature touches them, and on Pay Bill one that cannot take a bill now stays in its place, its button blocked.
2. Then every other place. On Pay Bill, the ones that can take a bill come before the ones that cannot ([Where checkout is on](../pay-bill/pay-is-waiter-led.md#where-checkout-is-on)).
3. Each group of those is ordered by its feed's row like any other list, slots and Temperature included. Ties keep the nearest place first, then the name.

With no location, Proximity counts as 1. The phone's in-list search and older builds ask with no page; they get every place nearest first, unscored. See [Pay bill](../pay-bill/README.md) and [Vouchers](../vouchers/README.md).

## SQL and TypeScript

`catalog_rank_lanes` and `map_rank_lanes` (STABLE, service role only, no row cap) answer the same places twice: `ids` by the score and `inorganic` by score × Premier, with `premier`, the Premier ids. `p_config` is `{organic, ad, premier1, premier2}`, both halves the feed's row (`feedConfig` in `rank-lanes-sql.ts`); the words organic and ad are only those two answers' names. SQL owns the arithmetic; TypeScript places the slots, cuts and shuffles.

`laneOf` in an answer names each id's feed, with `Premier` added for a place in a slot (`proximity`, `proximityPremier`), and a fill sends it back so each card carries `lane`. A name from an older build is ignored.

## What it replaced

Until 2026-12-18 ten lane rows (`params.recipes`: an Organic and an Inorganic row per feed) and `params.mix` held these numbers. No Edge Function, admin page or workflow reads or writes either, and MESITA-7917 deleted the stored copies. The two SQL ranks still read one number, `params.mix.growthWeightCap`, when it is set; it is not. The old numbers are in [One Home list](one-home-list.md).

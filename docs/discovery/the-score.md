# The score

Every list orders its places by one product of five factors; only the numbers of its row in [the feed table](lanes-and-feeds.md) differ. A number at 0 turns its factor off. This page gives the formula, then the three parts not covered in [Signals and the Premier factor](signals.md): Commerce, Timing and review growth. It ends with where the Foursquare number comes from and how an operator reads one place's score.

**Score = Proximity × Timing × Google × Foursquare × Commerce**, and a Premier slot picks by **Score × Premier**

| Part | Formula | Where it is defined |
|---|---|---|
| Premier | the feed's Premier number for a Premier place, else 1; in slots only | [Signals](signals.md#the-premier-factor) |
| Google | the Google mix, ((1 − w) × stars^S × reviews + w × stars^(S − 1) × growth)^Google, S the Google Stars Exponent (default 2) | [Signals](signals.md#google) |
| Foursquare | 1 + raw^Foursquare | [Signals](signals.md#google) |
| Commerce | 1 + Commerce Factor × commerce points | below |
| Timing | Rush now^Timing | below |
| Proximity | 1 ÷ (1 + (d ÷ Half distance)^Distance) | [Signals](signals.md#proximity) |

- The score is a plain product, never clamped or normalized.
- A place with no coordinates, measured from a point, has Proximity 0 while Distance is on. With Google on, a place with no reviews or no stars scores 0.
- **Credits and Pay** are scored in TypeScript by the same functions (`orderForDoor`, [The two money lists](lanes-and-feeds.md#the-two-money-lists)).
- **SQL does the ranking**: `catalog_rank_lanes` for Home and `map_rank_lanes` for the Map, both STABLE and service-role only. TypeScript (`recipeScore` in `_shared/discovery/pipeline-signals-score.ts`) scores only the cards it returns, for their breakdown (`area`), and the Chat Agent's area read. `availability.fixtures.ts` and `timing-weights.test.ts` pin the TypeScript and SQL arithmetic together.

## Commerce

**Commerce = 1 + Commerce Factor × commerce points**, and 1 whenever the factor is 0. It was the power (1 + points)^Commerce until MESITA-7448 (Pato, 2026-12-18: "commerce is not exponent but factor"). The factor read Payments until 2026-12-18 (Pato, MESITA-7373). SQL still calls the points `offer_points`.

- **Commerce points** are 0 to 4, one for each thing the place offers: Pay Bill, the Small voucher, the Big voucher, Bids. Nothing else counts (`commercePoints` in `_shared/discovery/pipeline-signals-score.ts`; SQL `place_commerce_points`).
- **Pay Bill counts** while a bill can be opened there: Mesita has not switched Pay Bill off (the owner has no such switch since MESITA-7661), and the place's open Commerce account holds a live balance limit (`checkoutOk`; the SQL ranks read the same facts, live mode only).
- **A voucher counts** while it is on sale: the place's Prepayments switch on, Mesita has not switched the place's vouchers off, and the voucher's own switch on. **Bids count** while the launch flag `bids` is on, the place's Bids switch is on and its Stripe account can charge. While the flag is off no place earns the Bids point.
- A place that offers nothing reads (1 + 0) = 1, so it keeps its score; each thing it offers adds the factor once. At a factor of 10, one to four things are ×11, ×21, ×31 and ×41.
- **Who reads it.** Any feed whose Commerce is above 0. Credits starts at 5 and Pay at 10; Proximity, Map and City start at 0, so what a place offers does not move them, and the SQL ranks skip the count.
- What Pay Bill is is [Pay bill](../pay-bill/README.md); what vouchers are is [Vouchers](../vouchers/README.md); what Bids are is [Bids](../bids/README.md).

## Timing

**Timing = Rush now^the feed's Timing**, applied once at the end. 0 means 1 for every place. It answers "is this a good time to go": a place that is open now and about to be busy rises; one that opens tomorrow sinks.

**Rush now** is the average of five periods, read from this hour on the place's own clock, each worth one fifth (`availability` in `_shared/core/local-time.ts`):

- **p0, now**: the Rush of this hour if the place is open this minute (the same Open or Closed the card shows), else 0.
- **p1 to p4**: the average Rush of the next 1, 16, 81 and 256 hours, cycling past the end of the week. The lengths are the fourth powers 1⁴ to 4⁴ (`TIMING_PERIOD_HOURS`; SQL `public.discovery_timing_periods()`), fixed in code; Admin has no card for them.

Rush is scaled so that an average hour of the week reads 1. A place with no opening hours reads as always closed: its Rush now is floored at 0.01, so it ranks last. Holidays and special closures are not modelled; the Rush table is a normal week.

**The Rush table.** Every place spreads 1,680 Rush units over the week (168 hours × 10), all on its open hours: an open hour is any calendar hour with an open minute, and anything seen at closed hours moves onto open ones. The place's **Visiting hours** (`place_enrichment.visiting_hours`: when guests come, from Google Popular Times or a model estimate) decide the spread; with no Visiting hours the units split evenly over the open hours. The table is stored as `place_enrichment.visiting_weights` (168 numbers from `discovery_visit_weights(hours, visiting_hours)`, kept by two triggers: `place_enrichment_visiting_weights` when Visiting hours change, `places_hours_visiting_weights` when the place's hours do; TypeScript twin `rushUnits`). How Visiting hours are built and refreshed is [Updation](../updation/README.md); the Business app's Admin page shows the table.

**Why feeds differ.** Proximity starts at 2: an open place leads, and a great place that opens later is lowered, not buried. Map and City start at 0.5 as a tie-break, because a great place that opens later still answers "what are the best places". Credits and Pay start at 0: guests often pay right before closing.

## Review growth

Growth puts recent momentum inside the Google mix (`_shared/discovery/review-growth.ts`; SQL `discovery_growth_bases` and `discovery_growth_weight`, pinned to the same numbers by tests).

- **Snapshots.** A Google review count is recorded only by a successful fresh Fast Update ([Updation](../updation/README.md)). At score time Discovery takes the earliest and the latest snapshot of the place's current Google listing within the last 90 days: reviews per day = (latest − earliest) ÷ days elapsed.
- **Missing history.** It needs two snapshots at least 7 days apart. One snapshot, a shorter span, a changed listing, or nothing inside 90 days: w is 0 and the place scores on its base alone.
- **The weight.** **w = 0.20 + 0.60 × min(observed days ÷ 30, 1)**: 34% at 7 days, 80% from 30 days on, never more. No setting changes it.
- **Flat places.** A watched place that gained no reviews, or lost some, has growth 0, so its Google is ((1 − w) × stars² × reviews)^Google: a flat place keeps only 20% of its base once watched for 30 days.
- **Units.** A rising place's velocity becomes a percentile among peers in the same city and first known family that also have rising reviews, then the matching quantile of stars × reviews in that cohort, so growth is in the same units as the base. With fewer than 8 rising peers in the family, the whole city is the cohort if it has 8; otherwise growth is not applied. The cohort is computed once per rank. Neither the final score nor Foursquare is turned into a percentile.

## Foursquare data

The Foursquare boost reads `foursquare_popularity`, Foursquare's own 0–1 score for the venue linked to the place. Create and Deep Update link a place to its Foursquare venue through Foursquare's Places search (`syncFoursquare`); `internal-foursquare-sync` (internal, service role) runs the same match over places in keyset batches, or refreshes linked ones. A place with no safe match keeps a 1× boost. The secret is `FOURSQUARE_KEY`. The match rules live with [Enrichment](../enrichment/README.md).

## Reading a score

- **Scores card** (Mesita Business › Admin, staff only): the place's Proximity-row score without Premier, Timing or distance, every part on its own row, read from stored numbers through the same scoring code. Every row is explained in [Scores](../business-app/scores.md).
- **Score overlay** (a temporary readout): on Home's photos a tag shows the feed and slot, Proximity, Google, Foursquare, Timing, Premier and the final score, all from the card's `area`. Admin › Discovery › Score overlay switches it (`general.showScores`); the catalog Edge Function sends `showScores` on every rank, and the apps draw the tag only when it is true. It is off by default: a config with no key, an older Edge Function that sends none, and a failed config read all hide it. Production had it on until `20270201140200_score_overlay_off.sql` set it to false (MESITA-6932, Pato saw the tag on Discover's photos). Display only. The switch left the console in MESITA-7319; the stored value is off.

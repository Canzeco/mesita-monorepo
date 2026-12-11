# The score

Home and the Map order places by one product of seven multipliers, the same formula in every lane; only the lane's exponents differ. This page gives the formula, then the three parts not covered in [Signals and the Premier factor](signals.md): Offers, Timing and review growth. It ends with where the Foursquare number comes from and how an operator reads one place's score.

**Score = Premier × Google × Stars × Foursquare × Offers × Timing × Proximity**

| Part | Formula | Where it is defined |
|---|---|---|
| Premier | premierFactor^Premier exponent | [Signals](signals.md#the-premier-factor) |
| Google | the Google mix, ((1 − w) × stars × reviews + w × growth)^Google exponent | [Signals](signals.md#google) |
| Stars | (stars ÷ 5)^Stars exponent | [Signals](signals.md#google) |
| Foursquare | 1 + raw^Foursquare exponent | [Signals](signals.md#google) |
| Offers | offer points^Offers exponent | below |
| Timing | Rush now^Timing exponent | below |
| Proximity | 1 ÷ (1 + (d ÷ Half distance)^Distance exponent) | [Signals](signals.md#proximity) |

- The score is a plain product, never clamped or normalized.
- The Map's lanes have no Proximity: it counts as 1. A place with no coordinates, measured from a point, has Proximity 0.
- **SQL does the ranking**: `catalog_rank_lanes` for Home and `map_rank_lanes` for the Map, both STABLE and service-role only. TypeScript (`recipeScore` in `_shared/discovery/pipeline-signals.ts`) scores only the cards it returns, for their breakdown (`area`), and the Chat Agent's area read. `availability.fixtures.ts` and `timing-weights.test.ts` pin the TypeScript and SQL arithmetic together.

## Offers

**Offers = offer points^Offers exponent**, and 1 whenever the exponent is 0.

- Offer points are how many of the place's selling vouchers are switched on, 0–2 (Small and Big), and 0 while Mesita has switched the place's vouchers off. The SQL function `place_vouchers_on` counts them; it still takes a Medium argument and ignores it, because Medium is off sale.
- An exponent above 0 with no points makes the whole score 0.
- **No list reads Offers today.** Home and Map lanes lock the exponent at 0, and the Buy Credits and Pay Bill lists do not rank by score at all ([Lanes and feeds](lanes-and-feeds.md)). What vouchers are is [Vouchers](../vouchers/README.md).

## Timing

**Timing = Rush now^the lane's Timing exponent**, applied once at the end. Exponent 0 means 1 for every place. It answers "is this a good time to go": a place that is open now and about to be busy rises; one that opens tomorrow sinks.

**Rush now** is the average of five periods, read from this hour on the place's own clock, each worth one fifth (`availability` in `_shared/core/local-time.ts`):

- **p0, now**: the Rush of this hour if the place is open this minute (the same Open or Closed the card shows), else 0.
- **p1 to p4**: the average Rush of the next 1, 16, 81 and 256 hours, cycling past the end of the week. The lengths are the fourth powers 1⁴ to 4⁴ (`TIMING_PERIOD_HOURS`; SQL `public.discovery_timing_periods()`), shown read-only in Admin › Discovery › Timing periods.

Rush is scaled so that an average hour of the week reads 1. A place with no opening hours reads as always closed: its Rush now is floored at 0.01, so it ranks last. Holidays and special closures are not modelled; the Rush table is a normal week.

**The Rush table.** Every place spreads 1,680 Rush units over the week (168 hours × 10), all on its open hours: an open hour is any calendar hour with an open minute, and anything seen at closed hours moves onto open ones. The place's **Visiting hours** (`place_profiles.visiting_hours`: when guests come, from Google Popular Times or a model estimate) decide the spread; with no Visiting hours the units split evenly over the open hours. The table is stored as `place_profiles.visiting_weights` (168 numbers, a generated column from `discovery_visit_weights(hours, visiting_hours)`; TypeScript twin `rushUnits`). How Visiting hours are built and refreshed is [Updation](../updation/README.md); the Business app's Admin page shows the table.

**Why lanes differ.** Nearby lanes weigh Timing heavily, because a closed place cannot answer "where can I go right now". Popular and Map lanes use a light exponent as a tie-break, because a great place that opens later still answers "what are the best places". Buy Credits and Pay Bill do not read it.

## Review growth

Growth puts recent momentum inside the Google mix (`_shared/discovery/review-growth.ts`; SQL `discovery_growth_bases` and `discovery_growth_weight`, pinned to the same numbers by tests).

- **Snapshots.** A Google review count is recorded only by a successful fresh Fast Update ([Updation](../updation/README.md)). At score time Discovery takes the earliest and the latest snapshot of the place's current Google listing within the last 90 days: reviews per day = (latest − earliest) ÷ days elapsed.
- **Missing history.** It needs two snapshots at least 7 days apart. One snapshot, a shorter span, a changed listing, or nothing inside 90 days: w is 0 and the place scores on its base alone.
- **The weight.** **w = 0.20 + 0.60 × min(observed days ÷ 30, 1)**: 34% at 7 days, 80% from 30 days on, never more. A stored `params.mix.growthWeightCap` loads and is ignored.
- **Flat places.** A watched place that gained no reviews, or lost some, has growth 0, so its Google is ((1 − w) × stars × reviews)^Google exponent: a flat place keeps only 20% of its base once watched for 30 days.
- **Units.** A rising place's velocity becomes a percentile among peers in the same city and first known family that also have rising reviews, then the matching quantile of stars × reviews in that cohort, so growth is in the same units as the base. With fewer than 8 rising peers in the family, the whole city is the cohort if it has 8; otherwise growth is not applied. The cohort is computed once per rank. Neither the final score nor Foursquare is turned into a percentile.

## Foursquare data

The Foursquare boost reads `foursquare_popularity`, Foursquare's own 0–1 score for the venue linked to the place. Create and Deep Update link a place to its Foursquare venue through Foursquare's Places search (`syncFoursquare`); `internal-foursquare-sync` (internal, service role) runs the same match over places in keyset batches, or refreshes linked ones. A place with no safe match keeps a 1× boost. The secret is `FOURSQUARE_KEY`. The match rules live with [Enrichment](../enrichment/README.md).

## Reading a score

- **Scores card** (Mesita Business › Admin, super-admin only, the first card; `ScoresCard.tsx` on the web, `state-cards.tsx` on the phone): read-only, scored with Popular Organic, the lane the place screen uses. The headline is Google (the mix × the Foursquare boost), without Premier and without distance. Its rows: recent and lifetime Google popularity (recent reads 0 while history is collecting), popularity at the active weights, Stars, the Foursquare raw score and its multiplier (with a link to Foursquare even when the score is missing), the Premier boost (1× while the lane's exponent is 0) and distance (it depends on the guest). It reads stored numbers through the same scoring code and calls nothing.
- **Score overlay** (a temporary readout): on Home's photos a tag shows the lane, Proximity, Google, Foursquare, Timing, Premier and the final score, all from the card's `area`. Admin › Discovery › Score overlay switches it (`general.showScores`); the catalog Edge Function sends `showScores` on every rank, and the apps draw the tag only when it is true. When the config read fails the overlay is off. Display only.

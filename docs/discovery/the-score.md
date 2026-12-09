# The score

One formula for every lane ([Lanes and feeds](lanes-and-feeds.md)):

**Score = Premier × Google × Stars × Foursquare × Offers × Timing × Proximity**

- Premier = premierFactor^Premier exponent; Google = the Google mix; Stars = (stars ÷ 5)^Stars exponent; Foursquare = 1 + raw^Foursquare exponent; Proximity = 1 ÷ (1 + (d ÷ Half distance)^Distance exponent). Each is in [Signals and the Premier factor](signals.md).
- **Offers** = offer points^Offers exponent, and 1 when that exponent is 0. The points are the number of vouchers the place has on, 0–3 (Small, Medium, Big), counted only while prepayments are on. Welcome is gone (MESITA-6212) and cannot be switched on; the SQL (`place_vouchers_on`, migrations `20261222153100` and `20270128154700`) still adds `place_settings.voucher_welcome`, a leftover that counts only on a row stored on before then. Exponent above 0 and no points makes the score 0. Home and Map lanes keep Offers exponent at 0, and the Buy Credits and Pay Bill lists do not rank by score, so no list reads Offers today.
- **Timing** = Rush now^Timing exponent (below).
- The Map's rows have no Proximity. A place with no coordinates, measured from a point, has Proximity 0.
- Home ranks in SQL (`catalog_rank_lanes`), the Map in SQL (`map_rank_lanes`); TypeScript (`recipeScore` in `_shared/discovery/pipeline-signals.ts`) scores only a card's breakdown, its `area`. `availability.fixtures.ts` and `timing-weights.test.ts` pin the TS and SQL arithmetic together.

## Timing

**Rush now** is the average of five periods read from this hour on the place's own clock, each worth 1/5 (`availability`, `_shared/core/local-time.ts`):

- **p0**, now: the Rush of this hour when the place is open this minute (the card's own Open or Closed, `isOpenAt`), else 0.
- **p1**, the Rush of the next hour; **p2**, the average Rush of the next 16 hours; **p3**, of the next 81; **p4**, of the next 256, cycling past the end of the week. The lengths are the fourth powers 1⁴ … 4⁴ (`TIMING_PERIOD_HOURS`, SQL `public.discovery_timing_periods()`, the admin's `catalog.ts`), shown read-only in Admin › Discovery › Timing periods.

Rush is read with an average hour of the week as 1. **Timing = Rush now^the lane's Timing exponent**, applied once at the end; exponent 0 = 1 for every place. A place with no opening hours reads 0.01: always closed, last. Holidays and special closures are not handled (the Rush table is a normal week).

- **The Rush table.** Every place holds 1,680 Rush units a week (168 hours × 10), all on its open hours: an open hour is any calendar hour with an open minute, and what Google or the model saw at closed hours moves onto the open hours. With no Visiting hours table the 1,680 split evenly over the open hours, so 24/7 reads 10 an hour and a place open few hours reads high while open. `place_profiles.visiting_weights` stores it (168 numbers, a generated column from `discovery_visit_weights(hours, visiting_hours)`); TS twin `rushUnits`. Google's Popular Times day runs \~05:00 to 04:59, so its hours 0–4 are the next calendar day.
- **Visiting hours** (`place_profiles.visiting_hours` {source: google \| model, at, share}, 24 percents a day). Deep Update rebuilds it on every run from Google Popular Times (the Apify Google Maps item's `popularTimesHistogram`), else one Enricher-model estimate from the profile alone (name, category, families, description, city, price level, opening hours; no reviews), with one retry. Create builds it right after the create response (one Apify Google run with no reviews or images, else the model estimate). Google is never replaced by the model; Foursquare is not a source. `admin-visiting-hours-build` backfills places with no table. The Business app › Admin shows the Rush table, closed hours as a dash, with its method above it.
- **Why the exponents differ.** Nearby lanes seed 4: on 210 live top-10 lists (7 days × six hours × 5 points), 4 holds 1.58 closed places per top 10 against 1.77 at 3, for −0.6% Google quality; a closed place cannot answer "where can I go right now". Popular and Map lanes seed 0.5, a tie-break: a great place that opens later still answers "what are the best places". Buy Credits and Pay Bill seed 0.

## Review growth

Growth lives inside the Google mix (`_shared/discovery/review-growth.ts`; SQL `discovery_growth_bases`, `discovery_growth_weight`).

- Snapshots come only from a successful fresh Fast Update ([Create · Enrich · Edit](../create-enrich-edit/README.md)). At score time the earliest and the latest snapshot for the place's current Google listing inside 90 days give reviews per day = (latest count − earliest count) ÷ the days elapsed.
- Two snapshots at least 7 days apart are required. One snapshot, a shorter span, a changed listing, or history older than 90 days leaves w at 0 (missing history). A watched place that gained nothing, or lost reviews, has a growth input of 0, so Google is ((1 − w) × stars × reviews)^Google exponent: a flat place keeps 20% of its base at 30 days.
- **w = 0.20 + 0.60 × min(observed days ÷ 30, 1)**: 34% at 7 days, 80% at 30 days, never above. A stored `params.mix.growthWeightCap` loads and is ignored.
- Positive velocity is a percentile among peers in the same city and first known family who also have rising reviews, then the matching quantile of stars × reviews in that cohort, so growth is in the same units. Fewer than 8 such peers in the family uses the whole city when it has 8; otherwise the place scores on its base alone. The cohort is computed once per rank. Neither the final score nor Foursquare is turned into a percentile.

## Foursquare data

The secret is `FOURSQUARE_KEY`. Create matches a place to Foursquare's own Places search (three queries: name, name without the branch in parentheses, distinctive words; 600 m, 10 each); the rule picks, else the Enricher model among plausible candidates within 600 m; a postal code is never read as a street number. One details call stores Pro + Premium fields raw in `place_foursquare.foursquare_details` (staff only), shown in the Business app's Admin Foursquare box. `internal-foursquare-sync` (internal, service role) runs the same match over unlinked places in keyset batches (`{after, limit ≤ 60, linked?}`; `linked: true` refreshes linked venues). A place with no safe match keeps a 1× boost. The Foursquare link comes only from that search, never from a web search.

## Reading a score

- **Scores card** (Mesita Business › Admin, super-admin only, its first card): read-only, for Popular Organic, the place screen's lane. The headline is Google (the mix × Foursquare boost), without Premier and without distance. Rows: Google recent popularity (0 while history is collecting, never a dash), Google lifetime popularity (reviews × stars), Google popularity at the active weights, Stars, Foursquare raw score and its multiplier (with View on Foursquare even when the score is missing), Premier boost (the plan, 1× when the lane's exponent is 0) and distance (it depends on the guest's location). It reads stored numbers through the same scoring code; opening it does not call Foursquare.
- **Score overlay** (temporary): on Home's photos a tag reads Lane, Proximity, Google, Foursquare (×boost), Timing, Premier and Final, all from the card's `area`; the Lane names the lane (Nearby Inorganic, Popular Inorganic…; an ad with no lane reads Inorganic). Admin › Discovery › Score overlay switches it (`general.showScores`, default on): the catalog EF sends `showScores` on every rank answer and the app draws the tag only when it is true. Display only.

**History.** Timing went from the next-10-hours window (MESITA-5250) through the whole-week hour weights (MESITA-5408) to five periods (MESITA-5421, 2026-12-02), with the fourth powers and p0 reading this hour's Rush since MESITA-6217 (2026-12-06). Offers counted bonus percents until MESITA-5212. The Peak factor (MESITA-5287) lived two hours.

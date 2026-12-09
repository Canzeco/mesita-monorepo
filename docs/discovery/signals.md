# Signals and the Premier factor

Part of [A. The model](the-model.md). Every signal lives in `_shared/discovery/pipeline-signals.ts` with its missing-data rule and its normalization beside its formula (both shown in the admin box). A value that is not a finite number scores 0, never NaN. Each recipe row (a lane, [Lanes and feeds](lanes-and-feeds.md)) carries its own exponents; how the signals multiply into one score is [The score](the-score.md).

## Description

cosine(request embedding, place summary embedding, `place_enrichment.embedding`), clamped to 0..1. Computed only when Deep runs (lazy). A place with no summary vector cannot be judged and is left out, not ranked as a mismatch.

## Proximity

**1 ÷ (1 + (d ÷ D)^e)**, D the lane's **Half distance** (km, 0.1–100) and e its **Distance exponent** (0–10, one decimal). The cap is one number used in two places, `PROXIMITY_EXPONENT_MAX` on the server and `EXPONENT_MAX` in admin, and a contract test keeps them equal.

- 1 at the point, ½ at D whatever e is, never 0. D is the radius of "here", the distance that changes no decision; e says what happens past it.
- At e = 1 the curve is the plain reciprocal: ⅓ at 2D, and past D the credit is D ÷ d, so only distance **ratios** order places: twice as far is half the credit at any scale, in a walking city or a car city alike. Under 1 the far keeps its credit; over 1 the curve is flat inside D and a cliff past it. At 0, Proximity is ½ for every place, so distance is ignored.
- Read by Home's lanes and Chat; the Map leaves it out (its distance only screens).
- No anchor: 1 for every place (the signal abstains). A place with no coordinates: 0. Raw distance never reaches a guest; the server snaps a point to \~110 m for retrieval only and scores Proximity from the raw centre.

## Google

The internal key is still `popularity` (`signals.popularity`, `params.popularity`, `name.popularityFloor`, `minPopularity`).

- **Google = the Google mix × the Foursquare boost × the Stars multiplier.**
- **The Google mix** is **((1 − w) × stars × reviews + w × growth)^Google exponent** (0–1, two decimals). Stars are linear inside the mix; the exponent is applied once, after the mix; never the word "root". With no usable review history w is 0, so a cold place is exactly (stars × reviews)^Google exponent. No rating, no review count or 0 reviews: 0; there is no new-place prior. How w and growth are measured: [The score](the-score.md) § Review growth.
- **Foursquare boost** = **1 + raw^Foursquare exponent**, raw Foursquare's own 0–1 popularity, the exponent 0–40 at two decimals (default 20). At most 2×. Exponent 0 makes any present score a 2× boost; a missing score (stored as null) or a measured 0 is 1×. A higher exponent concentrates the boost near the top of the scale.
- **Stars** = × **(stars ÷ 5)^Stars exponent**, the place's real Google rating; the exponent is per lane (`starsExp`, 0–20, one decimal, default 12; 0 = off). Live stars sit at 4.3–4.8 (p10–p90) while reviews run 249–8,045, so without it stars × reviews orders by review count. TS `starsMultiplier` and SQL `catalog_rank_lanes` (`p_config`'s `starsExp`) are the same math.
- Google reads Google's columns through a translation layer: `place_google` stores `google_stars_overall` / `google_review_count`, and getting that mapping wrong scores every place 0 while looking healthy in every log.

## The Premier factor

**premierFactor^Premier exponent.** premierFactor is fixed: 1 with no plan, 2 for Pro, 3 for Max (`PREMIER_FACTOR`, `_shared/premier/boost.ts`); each lane's **Premier exponent** (0–2, one decimal) is the only dial: exponent 2 reads 1 · 4 · 9.

- Organic lanes lock it at 0, so Premier never buys a higher organic rank. Every Inorganic lane seeds 2: Google × Foursquare in an Inorganic lane spreads about 2.4× from the 10th to the 90th percentile (291 live places, 2026-11-28), so ×4 / ×9 makes a paid place win an ad slot at equal distance while distance still decides.
- It never saves a place from the Google floor. Name and Deep do not read it, and nothing reorders after the score.
- The wire readout key is still `selectedFactor` (`area.selectedFactor` on Home, `score.selectedFactor` on the Map) and holds the Premier factor.
- What owners buy and what guests read: [E. Premier](premier.md).

**History.** Proximity's operator keys `params.proximity.halfKm` and `exponent` (one curve for all, 2026-10-29) became per-lane Half distance and Distance exponent with Ranking v2 (MESITA-4454, 2026-11-19); the cap rose from 4 to 10 (MESITA-5331, 2026-11-30). Google was **(1 + reviews × stars)^root** with an operator root until MESITA-4454, and Premier ×2 · ×5 on `boost_tier` until the fixed 1 · 2 · 3 (MESITA-5150, 2026-11-28).

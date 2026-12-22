# Signals and the Premier factor

A signal is a continuous score for one place; the Premier factor is the one multiplier a plan buys. Discovery has three signals: **Description** (how well a place's own summary fits the guest's words), **Proximity** (how close it is) and **Google** (how popular and well rated it is). Every signal lives in `_shared/discovery/pipeline-signals.ts` with its missing-data rule beside its formula (the Google mix, the Foursquare boost and Premier in `pipeline-signals-score.ts`), and the admin console shows both. A value that is not a finite number scores 0, never NaN. The powers each signal uses come from the row of the feed that is ranking ([The feed table](lanes-and-feeds.md)); how the signals multiply into one score is [The score](the-score.md).

## Description

**cosine(request embedding, place summary embedding)**, clamped to 0..1 (`descriptionSimilarity`).

- The place side is precomputed: each ready place has one embedding of its Semantic Summary (`place_enrichment.embedding`), written by [Enrichment](../enrichment/README.md). No name is ever embedded.
- The request side is embedded once, only when the Deep pipeline runs. No other pipeline pays for an embedding.
- A place with no summary embedding cannot be judged and is left out, not ranked as a mismatch.
- Only Deep reads it. See [The Deep pipeline](../chat-agent/deep-pipeline.md).

## Proximity

**1 ÷ (1 + (d ÷ D)^e)**, where d is the distance in km, D is the feed's **Half Distance** and e its **Distance Exponent** (`proximityFromDistance`).

- It is 1 at the point, exactly ½ at D whatever e is, and never 0. Read D as the radius of "here": the distance that changes no decision.
- e says what happens past D. At e = 1 the curve is the plain reciprocal: past D the credit is D ÷ d, so only distance ratios matter and a walking city and a car city rank alike. Under 1 a far place keeps its credit; over 1 the curve is flat inside D and a cliff past it. At 0 distance is off: 1 for every place.
- No anchor point: 1 for every place (the signal abstains instead of inventing a centre). A place with no coordinates, measured from a point: 0.
- Every feed can use it. Map and City start with Distance 0, so there distance only screens ([The Map](../map/the-map.md)); above 0 it is measured from the circle's centre.
- The exponent's upper bound is one number used in two places, `PROXIMITY_EXPONENT_MAX` on the server and `EXPONENT_MAX` in the admin, and a contract test keeps them equal.

## Google

The admin calls it Google; the code still calls it `popularity` (`signals.popularity`). It is three parts multiplied:

**Google = the Google mix × the Foursquare boost**

- **The Google mix** = **((1 − w) × stars^S × reviews + w × stars^(S − 1) × growth)^Google** (`googlePopularity`, `googleStarsFactor`). S is the feed's **Google Stars Exponent** (`googleStars`, default 2; Pato, MESITA-6911: "squared is enough"): stars live only here, inside Google, and the feed's Google number then raises the whole mix once more. The growth part is in stars × reviews units already, so it takes one power of stars less and both parts carry the same stars^S. w is the weight of recent review growth; with no usable review history w is 0, so a place with no history scores exactly (stars^S × reviews)^Google. At Google 0 it is off: 1 for every place. Otherwise, no rating, no review count, or 0 reviews: 0, and the place ranks last. There is no new-place prior. How w and growth are measured is [The score › Review growth](the-score.md#review-growth).
- **The Foursquare boost** = **1 + raw^Foursquare** (`foursquareBoost`), where raw is Foursquare's own 0–1 popularity for the place. It is at most 2×. A missing score or a measured 0 is 1×. 0 turns it off (1×); a high number concentrates the boost on the most popular places. Where the raw score comes from is [The score › Foursquare data](the-score.md#foursquare-data).
- **There is no separate Stars factor.** Stars act only inside Google, squared at the default, so they weigh little: with an equal review count and Google 0.33, a 4.0★ place scores 86% of a 5.0★ place and a 4.5★ place 93%. Review count leads, and places under 4.0 stars can reach a top 10. The SQL rank (`catalog_rank_lanes`, `map_rank_lanes`) does the same arithmetic.

The Google numbers come from `place_google` (`google_stars_overall`, `google_review_count`). If that mapping is wrong every place scores 0 while every log still looks healthy, so a mapping change needs a ranked check, not just a green build.

## The Premier factor

**Premier = the feed's Premier number for a Premier place, 1 for every other** (`premierFactorOf` in `_shared/premier/boost.ts`).

- Each feed has its own, **Premier Factor** on Admin › Discovery › Feeds (`params.feeds`, 1–10, default 2). It reads the place's `boost_tier`: Premier and old Max days count the same. The TypeScript score and the SQL rank (`p_config.premier1` / `premier2`) get the same number.
- **Only a Premier slot reads it.** The slot picks by score × Premier; a regular spot never counts Premier, so a plan never buys a higher regular rank ([The feed table › Premier slots](lanes-and-feeds.md#premier-slots)). Distance still decides between two Premier places.
- At × 1 a feed has no slots.
- It never saves a place from a gate, and Name and Deep do not read it. Nothing reorders after the score.
- On the wire the readout is called `selectedFactor` (`area.selectedFactor` on Home, `score.selectedFactor` on the Map), and it holds the Premier factor.
- **Hidden by Capabilities.** Admin › Capabilities › Premier off (MESITA-7700): the serving loader hands every feed's row with Premier ×1 and no slot (`withoutPremier`, `servedDiscoveryConfig`), so the TypeScript score and the SQL rank both rank as if no place were Premier, card rows carry `boost_tier` 0 and no map dot wears the Premier colour. The stored feed table is untouched ([Capabilities](../admins/capabilities.md)).
- Every Premier place reads **Premier** wherever it shows. What owners buy, renewals and the mark itself are [Premier](../premier/README.md).

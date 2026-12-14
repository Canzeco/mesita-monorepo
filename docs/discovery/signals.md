# Signals and the Premier factor

A signal is a continuous score for one place; the Premier factor is the one multiplier a plan buys. Discovery has three signals: **Description** (how well a place's own summary fits the guest's words), **Proximity** (how close it is) and **Google** (how popular and well rated it is). Every signal lives in `_shared/discovery/pipeline-signals.ts` with its missing-data rule beside its formula, and the admin console shows both. A value that is not a finite number scores 0, never NaN. The exponents each signal uses come from the lane that is ranking ([Lanes and feeds](lanes-and-feeds.md)); how the signals multiply into one score is [The score](the-score.md).

## Description

**cosine(request embedding, place summary embedding)**, clamped to 0..1 (`descriptionSimilarity`).

- The place side is precomputed: each ready place has one embedding of its Semantic Summary (`place_enrichment.embedding`), written by [Enrichment](../enrichment/README.md). No name is ever embedded.
- The request side is embedded once, only when the Deep pipeline runs. No other pipeline pays for an embedding.
- A place with no summary embedding cannot be judged and is left out, not ranked as a mismatch.
- Only Deep reads it. See [The Deep pipeline](../chat-agent/deep-pipeline.md).

## Proximity

**1 ÷ (1 + (d ÷ D)^e)**, where d is the distance in km, D is the lane's **Half distance** and e its **Distance exponent** (`proximityFromDistance`).

- It is 1 at the point, exactly ½ at D whatever e is, and never 0. Read D as the radius of "here": the distance that changes no decision.
- e says what happens past D. At e = 1 the curve is the plain reciprocal: past D the credit is D ÷ d, so only distance ratios matter and a walking city and a car city rank alike. Under 1 a far place keeps its credit; over 1 the curve is flat inside D and a cliff past it. At 0 every place gets ½, so distance is ignored.
- No anchor point: 1 for every place (the signal abstains instead of inventing a centre). A place with no coordinates, measured from a point: 0.
- Home's lanes and the Chat Agent's area read use it. The Map's lanes leave it out: on the Map distance only screens ([The Map](../map/the-map.md)).
- The exponent's upper bound is one number used in two places, `PROXIMITY_EXPONENT_MAX` on the server and `EXPONENT_MAX` in the admin, and a contract test keeps them equal.

## Google

The admin calls it Google; the code still calls it `popularity` (`signals.popularity`, `params.popularity`, `name.popularityFloor`). It is three parts multiplied:

**Google = the Google mix × the Foursquare boost**

- **The Google mix** = **((1 − w) × stars^S × reviews + w × stars^(S − 1) × growth)^Google exponent** (`googlePopularity`, `googleStarsFactor`). S is the lane's **Google Stars exponent**, 2 on every lane (Pato, MESITA-6911: "squared is enough"): stars live only here, inside Google, and the Google exponent then raises the whole mix once more. The growth part is in stars × reviews units already, so it takes one power of stars less and both parts carry the same stars^S. S = 1 is the old linear mix; S = 0 leaves stars out. w is the weight of recent review growth; with no usable review history w is 0, so a place with no history scores exactly (stars^S × reviews)^Google exponent. No rating, no review count, or 0 reviews: 0, and the place ranks last. There is no new-place prior. How w and growth are measured is [The score › Review growth](the-score.md#review-growth).
- **The Foursquare boost** = **1 + raw^Foursquare exponent** (`foursquareBoost`), where raw is Foursquare's own 0–1 popularity for the place. It is at most 2×. A missing score or a measured 0 is 1×. Exponent 0 makes any present score a 2× boost; a high exponent concentrates the boost on the most popular places. Where the raw score comes from is [The score › Foursquare data](the-score.md#foursquare-data).
- **There is no separate Stars factor** since MESITA-6911. It was (stars ÷ 5)^12 on every lane, outside Google; Pato removed it and nested stars inside Google, squared. Stars now weigh far less: with an equal review count and Google exponent 0.33, a 4.0★ place scores 86% of a 5.0★ place (it scored 6% before) and a 4.5★ place 93% (27%). So review count leads again, and places under 4.0 stars can reach a top 10. The stored key is still `starsExp` and the admin label is Google Stars exponent. The SQL rank (`catalog_rank_lanes`, `map_rank_lanes`) does the same arithmetic.

The Google numbers come from `place_google` (`google_stars_overall`, `google_review_count`). If that mapping is wrong every place scores 0 while every log still looks healthy, so a mapping change needs a ranked check, not just a green build.

## The Premier factor

**Premier = premierFactor^Premier exponent** (`premierBoost`).

- premierFactor comes from the plan: 1 with no plan; for a Premier place it is the **Premier multiplier**, one operator number on Admin › Discovery › Feeds (`params.mix.premierMultiplier`, 1–10, two decimals, default 2, the factor Pro had; MESITA-6694). A place that still holds old Max days scores the larger of 3 and the multiplier, so Max never ranks below Premier. `premierFactorOf` in `_shared/premier/boost.ts` reads it from the place's `boost_tier`; the TypeScript score and the SQL rank (`p_config.premier1` / `premier2`, `premierFactors` in `area-pipeline.ts`) get the same numbers. Multiplier 1 ranks a Premier place exactly like no plan; 2 doubles its score in a lane with Premier exponent 1.
- Each lane's **Premier exponent** then raises it: the Inorganic lanes' default exponent 2 turns multiplier 2 into a 4× boost. Pato's one number is the multiplier; the exponents stay lane tuning.
- **Organic lanes lock the exponent at 0**, so a plan never buys a higher organic rank. Inorganic lanes carry a positive exponent, so in the ad slots a paid place outranks an unpaid one at a similar distance while distance still decides among equals.
- It never saves a place from a gate, and Name and Deep do not read it. Nothing reorders after the score.
- On the wire the readout is called `selectedFactor` (`area.selectedFactor` on Home, `score.selectedFactor` on the Map), and it holds the Premier factor.
- Every Pro or Max place reads **Promoted** wherever it shows. What owners buy, renewals and the mark itself are [Premier](../premier/README.md).

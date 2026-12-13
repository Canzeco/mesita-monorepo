# Scores

**Scores** is the first card on a place's [Admin](admin.md) page in Mesita Business: a read-only breakdown of how popular Mesita thinks the place is, and why. Only Mesita staff see it. It answers one question: "where would this place rank, before we know who is looking and before anyone pays?"

## Where the numbers come from

`business-place-get` builds the card for a super-admin and sends `scores: null` to everyone else (`loadPlaceScores` in `supabase/supabase/functions/_shared/places/place-scores.ts`). It reads only what is stored: the place's Google stars and review count, its review-count history, its Foursquare score and link, and its Premier rank. It calls neither Google nor Foursquare. The web card is `ScoresCard.tsx`; the phone's twin is `ScoresCard` in `apps/mobile/src/features/business/admin/state-cards.tsx`. Both draw the rows the server sends, so the two can never disagree.

The arithmetic is Discovery's own functions (`googlePopularity`, `starsMultiplier`, `foursquareBoost` and `premierBoost` in `_shared/discovery/pipeline-signals.ts`), run with the exponents of the **Popular Organic** lane, the lane the place screen and Home's Popular feed use. The exponents are live: the operator sets them in the admin console's Discovery page, and the card reads them on every open. So the card is exactly the place's Popular Organic score with two parts left out. The full formula and every lane are [The score](../discovery/the-score.md).

## The card, row by row

The subtitle names the lane: **Popular Organic · the place screen's ranking**. The headline is the formula the first row computes: **Mesita popularity = Google popularity × Stars × Foursquare boost**.

| Row | Value | Line under it |
|---|---|---|
| Mesita popularity | Google popularity × Stars × Foursquare boost | Premier and distance are not in this number. |
| Google recent popularity | growth base^Google exponent, or 0 | the review history (below) |
| Google lifetime popularity | (stars × reviews)^Google exponent | the review count and the stars |
| Google popularity | the mix of the two, below | recent w% · lifetime (100 − w)% |
| Stars | (stars ÷ 5)^Stars exponent | the stars, or "No rating." |
| Foursquare popularity | Foursquare's raw 0–1 score, or Unavailable | the boost it gives, and View on Foursquare |
| Premier boost | the plan's factor^Premier exponent | the plan, and what this lane applies |
| Distance | always — | Distance depends on the guest's location. |

Numbers are rounded to two decimals; multipliers end in ×.

### Mesita popularity

The product of Google popularity, Stars and the Foursquare boost. It is the score the place would get in Popular Organic if Premier and distance counted 1. Premier is left out because the organic lane ignores the plan by design; distance is left out because it depends on where each guest stands. Offers and Timing are not in it either: Offers is locked at 0 in every Home and Map lane, and Timing changes hour by hour with the place's Rush table.

### Google recent and lifetime popularity

Mesita measures a place's Google fame two ways.

- **Lifetime** is everything the place has earned so far: stars × review count, raised to the lane's **Google exponent**. The exponent is below 1, so a place with ten times the reviews does not score ten times higher; it flattens the giants.
- **Recent** is momentum: how fast the place gains reviews now. Each successful Fast Update records the Google review count. Over the last 90 days Mesita takes the first and last count, turns reviews per day into a percentile among rising places in the same city and family, and maps it back into stars × reviews units, so recent and lifetime can be added. The rules (the 7-day minimum, the cohort of 8, the 90-day window) are [Review growth](../discovery/the-score.md#review-growth).

Recent is never blank. It reads **0** until there is a measurement, and the line under it says why:

- **Collecting history.** Fewer than two counts at least 7 days apart, or the Google listing changed.
- **Not enough nearby places to measure growth yet.** The city and family have too few rising places to rank against.
- **+N reviews in D days · R/day.** The measurement itself. A place that gained nothing, or lost reviews, shows its real change and a recent of 0.

### Google popularity

**Google popularity = ((1 − w) × stars × reviews + w × growth base)^Google exponent**. The two rows above are each part raised to the exponent on its own, so with both parts present Google popularity is close to, but not exactly, their weighted sum. **w** is the weight on recent: 0 while history is collecting, then 0.20 + 0.60 × min(days watched ÷ 30, 1), from 34% at 7 days to 80% from 30 days on. The line shows the split as **recent w% · lifetime (100 − w)%**. A place watched for 30 days that gained no reviews keeps only 20% of its lifetime score: Mesita rewards places people are going to now.

### Stars

**(stars ÷ 5)^Stars exponent**, a multiplier at most 1×. Lifetime popularity already counts stars once; this row counts them again, steeply, so a 4.9 place beats a 4.3 place with more reviews. No rating, or an exponent of 0, is 1×.

### Foursquare popularity

Foursquare's own score for the venue, 0 to 1, built from real visits compared with places nearby. The value column shows the raw score; the line shows the boost it gives, **1 + raw^Foursquare exponent**, so it lifts a place by up to 2× and never lowers one. A place with no score reads **Unavailable · 1×**.

The score arrives only through Foursquare's Places API: Create and Deep Update match the place to a venue, then read its details (`_shared/enrich/foursquare-places.ts`); a Deep Update of an already linked place reads the score again without searching. So a place can be linked (Links Found says Foursquare Found, the Foursquare card says "Linked; details not read yet") and still read Unavailable here until a Deep Update reads its details. **View on Foursquare** opens the venue whenever a link is stored, score or not.

### Premier boost

What the paid plan would add in this lane: the plan's factor raised to the lane's **Premier exponent**. Popular Organic is an organic lane, so its Premier exponent is 0 and the boost is **1×** for every plan; when the place has a plan the line says so ("Popular Organic uses Premier exponent 0, so this lane applies 1×"). Premier counts only in the Inorganic lanes that fill the ad slots ([Lanes and feeds](../discovery/lanes-and-feeds.md)). The plan comes from `places.premier_tier` and its factor from `premierFactorOf` in `_shared/premier/boost.ts`, at the live Premier multiplier the operator sets on Admin › Discovery › Feeds (`params.mix.premierMultiplier`, default 2; MESITA-6694); what the plans sell is [Premier](../premier/README.md).

### Distance

Always a dash. Distance is Proximity in the full score, **1 ÷ (1 + (d ÷ Half distance)^Distance exponent)**, and d is the gap between this place and the guest, so no single number fits the place. See [Signals](../discovery/signals.md#proximity).

## A worked example

Taquería Orinoco (TEC) on 11 Dec 2026: 8,891 Google reviews at 4.7 stars, no review history yet, no Foursquare score, no plan.

- Lifetime: 4.7 × 8,891 = 41,788, raised to the Google exponent: **33.49**.
- Recent: **0**, "Collecting history."; so w = 0 and Google popularity is lifetime alone, **33.49**, "recent 0% · lifetime 100%".
- Stars: (4.7 ÷ 5)^Stars exponent = **0.48×**.
- Foursquare: linked, but no score read yet: **Unavailable · 1×**.
- Mesita popularity: 33.49 × 0.48 × 1 = **15.94**.
- Premier: No plan, **1×**. Distance: **—**.

Once two Fast Updates a week apart have recorded its review count, recent starts to count and w climbs toward 80%; once a Deep Update reads its Foursquare score, the boost rises above 1×.

## What it is not

The card never writes, never refreshes a source and is not the order a guest sees: Home and the Map rank in SQL with the full product, the lane's Timing and the guest's distance, then weave the Inorganic lane's ads in. For a feed's live score per card, turn on Admin › Discovery › Score overlay (off by default) and Home's photos carry the tag ([The score](../discovery/the-score.md#reading-a-score)).

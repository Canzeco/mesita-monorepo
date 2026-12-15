// Discovery ranking v2 (MESITA-4454): the recipe bounds, the Recipe row and
// the score that multiplies the signals into one number. Split from
// pipeline-signals.ts (MESITA-7049), which keeps Proximity, Popularity and
// Description.

import { PROXIMITY_EXPONENT_DEFAULT, proximityFromDistance } from "./pipeline-signals.ts";
import {
  blendPopularity,
  establishedBase,
  GROWTH_CAP_DEFAULT,
  type GrowthTerm,
} from "./review-growth.ts";

// ── Discovery ranking v2 (MESITA-4454): one formula, two lanes, three modes ──
//
//   Score     = Premier boost × Popularity × Proximity × Payments × Timing
//   Popularity = Google popularity × Foursquare boost
//   Google popularity = (((1 − w) × stars × reviews + w × growthBase) × stars^(StarsExp − 1)) ^ GoogleExp
//   Foursquare boost = 1 + raw ^ exponent   (missing or 0 raw → 1×; exponent 0 → 2×)
//   Proximity = 1 ÷ (1 + (distance ÷ HalfDistance) ^ DistanceExp)   (Map: none)
//   Payments = (1 + payment points) ^ PaymentsExp;  Timing = max(0.01, Rush) ^ TimingExp
//   premierFactor = 1 with no plan, `params.mix.premierMultiplier` (default 2)
//   for Premier, at least 3 for an old Max (premierFactorOf, premier/boost.ts);
//   premierBoost = premierFactor ^ PremierExp
//   w = 0 with no usable review history, so a cold place is (stars × reviews) ^ GoogleExp
//
// Every number is a recipe row (`params.recipes`, discovery-recipes.ts); the
// SQL copy is `catalog_rank_lanes` (pinned by catalog_rank_lanes.test.sql on
// the same hand values as pipeline-signals.test.ts).

/** The Google Stars exponent (MESITA-6911; was the outer Stars exponent of
 *  MESITA-5510): the power of stars inside Google's base, stars^S × reviews.
 *  2 on every lane (Pato: "squared is enough"); 0 leaves stars out. */
export const STARS_EXP_MIN = 0;
export const STARS_EXP_MAX = 5;

/** THE GOOGLE STARS FACTOR (MESITA-6911): stars act only inside Google.
 *  Google's base is stars × reviews (establishedBase, the growth cohort's
 *  units); the lane's Google Stars exponent S makes it stars^S × reviews by
 *  multiplying the whole mix, growth included, by stars^(S − 1). S = 1 is the
 *  base as it was; S = 0 leaves stars out; absent reads 1. A place with no
 *  stars has base 0 already, so this never divides by 0. The stored key and
 *  the SQL argument stay `starsExp`. SQL twin: catalog_rank_lanes and
 *  map_rank_lanes (`stars_clamped`). */
export function googleStarsFactor(
  rating: number | null | undefined,
  starsExp: number | null | undefined,
): number {
  const e = typeof starsExp === "number" && Number.isFinite(starsExp) && starsExp >= 0 ? starsExp : 1;
  if (typeof rating !== "number" || !Number.isFinite(rating) || rating <= 0) return 0;
  return Math.pow(Math.min(5, rating), e - 1);
}

/** Recipe bounds (DX-a, Names: never "root"). Half distance and Distance
 *  exponent are Proximity's own (above). */
/** 0 since MESITA-5172 (Pato): Google ignored, every place 1. */
export const GOOGLE_EXP_MIN = 0;
export const GOOGLE_EXP_MAX = 1;
export const PREMIER_EXP_MIN = 0;
export const PREMIER_EXP_MAX = 2;
/** Payments exponent (MESITA-5030; the stored key stays `offersExp`). 0 means
 *  the multiplier is 1. Up to 10 since MESITA-6911 (Pato: "very strong"). */
export const OFFERS_EXP_MIN = 0;
export const OFFERS_EXP_MAX = 10;
/** Timing exponent (MESITA-5250, MESITA-5364, MESITA-5421): Timing = R^exp,
 *  R the place's Rush now (local-time.ts availability: five periods from this
 *  hour, an average hour = 1). 0 = off. Nearby 4 (MESITA-6218), Popular and the Map 0.5. */
export const TIMING_EXP_MIN = 0;
export const TIMING_EXP_MAX = 10;
export const TIMING_EXP_DEFAULT = 0;
/** R when a place has no hours: closed (Pato, 2026-12-01, MESITA-5318: "if no
 *  google hours, just leave it as always closed"). */
export const TIMING_UNKNOWN_X = 0;
/** The least R Timing reads, so a place with no hours ranks last by its other
 *  signals instead of scoring 0. Every place with a Rush table reads above it. */
export const TIMING_FLOOR = 0.01;
/** Foursquare boost: 1 + raw^exponent (the factor was always 1 and is gone,
 *  MESITA-6210). Exponent 0 is raw^0, so any present score is 2×. */
export const FOURSQUARE_EXPONENT_MIN = 0;
export const FOURSQUARE_EXPONENT_MAX = 40;
const FOURSQUARE_EXPONENT_DEFAULT = 20;
/** The mix: per-mode Temperature (the shuffle's) and the ad cadence. No ad
 *  floor since MESITA-5029. */
export const MIX_TEMPERATURE_MIN = 0;
export const MIX_TEMPERATURE_MAX = 5;
export const AD_EVERY_MIN = 0;
export const AD_EVERY_MAX = 10;
/** Growth's share of Popularity once a place has 30 days of review history. */
export const GROWTH_WEIGHT_CAP_MIN = 0;
export const GROWTH_WEIGHT_CAP_MAX = 0.8;
/** Premier's rank multiplier (MESITA-6694): the premierFactor a Premier
 *  place (tier 1) earns, before the lane's Premier exponent. Pato sets it in
 *  Admin › Discovery › Feeds; 2 is the factor Pro had (MESITA-5150), so the
 *  default changes nothing. 1 = Premier ranks like no plan. */
export const PREMIER_MULTIPLIER_MIN = 1;
export const PREMIER_MULTIPLIER_MAX = 10;
export const PREMIER_MULTIPLIER_DEFAULT = 2;

/** One recipe row. `halfKm` and `distanceExp` are null on the Map's rows
 *  (no Proximity there); `premierExp` is 0 on every Organic row. */
export type Recipe = {
  halfKm: number | null;
  distanceExp: number | null;
  googleExp: number;
  /** The Google Stars exponent (MESITA-6911): the power of stars inside
   *  Google, stars^this × reviews (googleStarsFactor). Absent reads 1, the
   *  base as it was before MESITA-6911. */
  starsExp?: number;
  /** Applied to raw Foursquare popularity (0–1): the boost is 1 + raw^this, up to 2×. */
  foursquareExponent: number;
  premierExp: number;
  /** The Payments exponent: 0 means Payments is 1. Above 0, (1 + payment
   *  points) raised to this. */
  offersExp: number;
  /** Timing exponent (MESITA-5250): score × max(0.01, Rush)^this. 0 = off.
   *  Absent on an old literal = 0. */
  timingExp?: number;
  /** A Catalog lane's batch (MESITA-4517): how many places it gives each
   *  weave. Null on the Map's rows; absent on a caller's literal = 10. */
  batch?: number | null;
};

/**
 * Popularity: (blend) ^ GoogleExp. With no growth term the blend is
 * stars × reviews, so a cold place matches the linear-stars formula exactly.
 * Unbounded, never normalized. 0 reviews, no stars, or no review count → 0
 * (MESITA-4454; the old `1 +` kept it at 1).
 */
export function googlePopularity(
  candidate: { rating?: number | null; reviewCount?: number | null },
  googleExp: number,
  term?: GrowthTerm,
  cap: number = GROWTH_CAP_DEFAULT,
  starsExp?: number | null,
): number {
  const mix = blendPopularity(establishedBase(candidate.rating, candidate.reviewCount), term, cap);
  if (!(mix > 0)) return 0;
  // MESITA-6911: ((1 − w) × stars^S × reviews + w × stars^(S−1) × growth).
  const base = mix * googleStarsFactor(candidate.rating, starsExp);
  if (!(base > 0)) return 0;
  const g = Number.isFinite(googleExp) && googleExp >= 0 ? googleExp : 1;
  return Math.pow(base, g);
}

/**
 * 1 + raw^exponent. A missing score or a measured 0 is exactly 1×. Raw is
 * Foursquare's 0–1 popularity; values outside that clip. Exponent 0 is
 * raw^0 = 1, so any present score is 2×. A missing exponent falls back to the
 * default. A negative one is 1×.
 */
export function foursquareBoost(
  raw: number | null | undefined,
  exponent: number,
): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return 1;
  const e = Number.isFinite(exponent) ? exponent : FOURSQUARE_EXPONENT_DEFAULT;
  if (e < 0) return 1;
  const clipped = Math.min(1, Math.max(0, raw));
  return 1 + Math.pow(clipped, e);
}

/** premierFactor ^ PremierExp: 1 whenever the exponent is 0. */
export function premierBoost(premierFactor: number, premierExp: number): number {
  const f = Number.isFinite(premierFactor) && premierFactor > 0 ? premierFactor : 1;
  const e = Number.isFinite(premierExp) && premierExp > 0 ? premierExp : 0;
  return Math.pow(f, e);
}

/** PAYMENT POINTS (MESITA-6911), 0 to 3: one point for each thing the place
 *  sells. The Small voucher on, the Big voucher on, Bids on. Nothing else
 *  counts. The caller decides what "on" means (a voucher really on sale; bids
 *  switched on at a place that can charge, with the launch flag on). SQL twin:
 *  `public.place_payment_points`. */
export function paymentPoints(sells: { small: boolean; big: boolean; bids: boolean }): number {
  return (sells.small ? 1 : 0) + (sells.big ? 1 : 0) + (sells.bids ? 1 : 0);
}

/** Payments = (1 + payment points) ^ Payments exponent (MESITA-6911). A
 *  place that sells nothing reads 1, never 0, so it keeps a score; exponent 0
 *  is 1 for every place. The stored key and the name keep "offers". */
export function offersMultiplier(points: number | null | undefined, offersExp: number): number {
  const e = Number.isFinite(offersExp) && offersExp > 0 ? offersExp : 0;
  if (e === 0) return 1;
  const p = typeof points === "number" && Number.isFinite(points) && points > 0 ? points : 0;
  return Math.pow(1 + p, e);
}

/** THE PAYMENT LANES' SCORE (MESITA-6911): Premier × Payments × Proximity,
 *  for Buy Credits Inorganic and Pay Bill Inorganic. Google, Stars,
 *  Foursquare and Timing play no part. `distanceKm` null with an anchor is a
 *  place with no coordinates (Proximity 0); with no anchor Proximity
 *  abstains (1), as in `recipeScore`. */
export function paymentLaneScore(
  place: { points: number; premierFactor: number; distanceKm: number | null },
  hasAnchor: boolean,
  recipe: Pick<Recipe, "halfKm" | "distanceExp" | "premierExp" | "offersExp">,
): number {
  let prox = 1;
  if (recipe.halfKm !== null && hasAnchor) {
    prox = place.distanceKm === null
      ? 0
      : proximityFromDistance(place.distanceKm, recipe.halfKm, recipe.distanceExp ?? PROXIMITY_EXPONENT_DEFAULT);
  }
  return premierBoost(place.premierFactor, recipe.premierExp) * offersMultiplier(place.points, recipe.offersExp ?? 0) * prox;
}

/** Timing (MESITA-5250, MESITA-5364, MESITA-5421): R^exp, R = Rush now
 *  (local-time.ts availability): 1 for a place that reads like an average
 *  hour, more when it is open now and its busy hours are near, less when they
 *  are far. The exponent is applied here, once, never per hour. Exponent 0 is
 *  1 for every place. No hours (null R) reads TIMING_FLOOR. */
export function timingMultiplier(x: number | null | undefined, timingExp: number | null | undefined): number {
  const e = typeof timingExp === "number" && Number.isFinite(timingExp) && timingExp > 0 ? timingExp : 0;
  if (e === 0) return 1;
  const v = typeof x === "number" && Number.isFinite(x) ? x : TIMING_UNKNOWN_X;
  return Math.pow(Math.max(TIMING_FLOOR, v), e);
}

/** One place's v2 score and its parts. `proximity` is null when the recipe
 *  has no Proximity (a Map row) or there is no anchor to measure from — it
 *  then counts as 1 (abstains). */
type RecipeScore = {
  proximity: number | null;
  popularity: number;
  premierFactor: number;
  premierBoost: number;
  /** The Timing multiplier (MESITA-5421): Rush now ^ exp. */
  timing: number;
  final: number;
};

/**
 * THE v2 SCORE (MESITA-4454) for a candidate at `distanceKm` (null = no
 * anchor, or no coordinates when `placed` is false). A Map row (null
 * `halfKm`) has no Proximity. A place with no coordinates, measured from an
 * anchor, has Proximity 0.
 */
export function recipeScore(
  candidate: {
    rating?: number | null;
    reviewCount?: number | null;
    foursquarePopularity?: number | null;
    /** Payment points, 0-3: Small, Big, Bids (paymentPoints; SQL place_payment_points). Absent counts as 0. */
    offerPoints?: number | null;
    /** Rush now (MESITA-5421; local-time.ts availability); null or
     *  absent = no hours, read as closed. */
    timingX?: number | null;
  },
  distanceKm: number | null,
  hasAnchor: boolean,
  premierFactor: number,
  recipe: Recipe,
  growth?: { term?: GrowthTerm; cap?: number },
): RecipeScore {
  const google = googlePopularity(candidate, recipe.googleExp, growth?.term, growth?.cap, recipe.starsExp);
  const popularity = google * foursquareBoost(
    candidate.foursquarePopularity,
    recipe.foursquareExponent ?? FOURSQUARE_EXPONENT_DEFAULT,
  );
  const boost = premierBoost(premierFactor, recipe.premierExp);
  const offers = offersMultiplier(candidate.offerPoints, recipe.offersExp ?? 0);
  const timing = timingMultiplier(candidate.timingX, recipe.timingExp);
  let prox: number | null = null;
  if (recipe.halfKm !== null && hasAnchor) {
    prox = distanceKm === null
      ? 0
      : proximityFromDistance(distanceKm, recipe.halfKm, recipe.distanceExp ?? PROXIMITY_EXPONENT_DEFAULT);
  }
  return {
    proximity: prox,
    popularity,
    premierFactor,
    premierBoost: boost,
    timing,
    final: (prox ?? 1) * popularity * boost * offers * timing,
  };
}

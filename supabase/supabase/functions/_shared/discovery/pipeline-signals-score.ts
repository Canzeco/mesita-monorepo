// Discovery's ranking (MESITA-4454, MESITA-7432): the Recipe's numbers and
// the score that multiplies the signals into one number. Split from
// pipeline-signals.ts (MESITA-7049), which keeps Proximity, Popularity and
// Description.

import { PROXIMITY_EXPONENT_DEFAULT, proximityFromDistance } from "./pipeline-signals.ts";
import {
  blendPopularity,
  establishedBase,
  type GrowthTerm,
} from "./review-growth.ts";

// ── One formula for every feed (MESITA-4454, MESITA-7432) ────────────────────
//
//   Score     = Proximity × Timing × Google × Foursquare × Commerce
//   Proximity = 1 ÷ (1 + (distance ÷ half distance) ^ exp)
//   Timing    = max(0.01, Rush) ^ exp
//   Google    = (((1 − w) × stars × reviews + w × growthBase) × stars) ^ exp
//   Foursquare = 1 + raw ^ exp        (missing or 0 raw → 1×)
//   Commerce  = (1 + commerce points) ^ exp
//   A Premier slot multiplies by the feed's Premier number (premierExp 1).
//   w = 0 with no usable review history
//
// EXPONENT 0 TURNS A FACTOR OFF: it reads 1 for every place, whatever the
// place has or lacks. The numbers are the feed's row (`params.feeds`,
// discovery-feed-params.ts); the SQL copies are `catalog_rank_lanes` and
// `map_rank_lanes`, pinned by catalog_rank_lanes.test.sql on the same hand
// values as pipeline-signals.test.ts.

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

/** R when a place has no hours: closed (Pato, 2026-12-01, MESITA-5318: "if no
 *  google hours, just leave it as always closed"). */
const TIMING_UNKNOWN_X = 0;
/** The least R Timing reads, so a place with no hours ranks last by its other
 *  signals instead of scoring 0. Every place with a Rush table reads above it. */
export const TIMING_FLOOR = 0.01;

/** One score's numbers (`feedRecipe`). A null `halfKm` is no Proximity. */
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
  /** 1 for a Premier slot's pick, else 0. */
  premierExp: number;
  /** The Commerce exponent: (1 + commerce points) ^ this. */
  offersExp: number;
  /** Timing exponent (MESITA-5250): max(0.01, Rush) ^ this. Absent = 0. */
  timingExp?: number;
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
  starsExp?: number | null,
): number {
  // Off: every place reads 1, one with no reviews included (MESITA-7432).
  if (googleExp === 0) return 1;
  const mix = blendPopularity(establishedBase(candidate.rating, candidate.reviewCount), term);
  if (!(mix > 0)) return 0;
  // MESITA-6911: ((1 − w) × stars^S × reviews + w × stars^(S−1) × growth).
  const base = mix * googleStarsFactor(candidate.rating, starsExp);
  if (!(base > 0)) return 0;
  const g = Number.isFinite(googleExp) && googleExp >= 0 ? googleExp : 1;
  return Math.pow(base, g);
}

/**
 * 1 + raw^exponent. A missing score or a measured 0 is exactly 1×. Raw is
 * Foursquare's 0–1 popularity; values outside that clip. Exponent 0 is off,
 * 1× (MESITA-7432; it was 2×), and so is a missing or negative one.
 */
export function foursquareBoost(
  raw: number | null | undefined,
  exponent: number,
): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return 1;
  if (!(Number.isFinite(exponent) && exponent > 0)) return 1;
  return 1 + Math.pow(Math.min(1, raw), exponent);
}

/** premierFactor ^ PremierExp: 1 whenever the exponent is 0. */
export function premierBoost(premierFactor: number, premierExp: number): number {
  const f = Number.isFinite(premierFactor) && premierFactor > 0 ? premierFactor : 1;
  const e = Number.isFinite(premierExp) && premierExp > 0 ? premierExp : 0;
  return Math.pow(f, e);
}

/** COMMERCE POINTS (MESITA-7373; MESITA-6911 before it), 0 to 4: one point for
 *  each thing the place offers. Pay Bill on, the Small voucher on, the Big
 *  voucher on, Bids on. Nothing else counts. The caller decides what "on"
 *  means (a bill can be opened there; a voucher really on sale; bids switched
 *  on at a place that can charge, with the launch flag on). SQL twin:
 *  `public.place_commerce_points`. */
export function commercePoints(offers: { payBill: boolean; small: boolean; big: boolean; bids: boolean }): number {
  return (offers.payBill ? 1 : 0) + (offers.small ? 1 : 0) + (offers.big ? 1 : 0) + (offers.bids ? 1 : 0);
}

/** Commerce = (1 + commerce points) ^ Commerce exponent (MESITA-6911). A
 *  place that offers nothing reads 1, never 0, so it keeps a score; exponent 0
 *  is 1 for every place. The stored key and the name keep "offers". */
export function offersMultiplier(points: number | null | undefined, offersExp: number): number {
  const e = Number.isFinite(offersExp) && offersExp > 0 ? offersExp : 0;
  if (e === 0) return 1;
  const p = typeof points === "number" && Number.isFinite(points) && points > 0 ? points : 0;
  return Math.pow(1 + p, e);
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
 *  has no Proximity (Distance 0) or there is no anchor to measure from — it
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
 * anchor, or no coordinates). Distance 0 (or a null `halfKm`) has no
 * Proximity. A place with no coordinates, measured from an
 * anchor, has Proximity 0.
 */
export function recipeScore(
  candidate: {
    rating?: number | null;
    reviewCount?: number | null;
    foursquarePopularity?: number | null;
    /** Commerce points, 0-4: Pay Bill, Small, Big, Bids (commercePoints; SQL place_commerce_points). Absent counts as 0. */
    offerPoints?: number | null;
    /** Rush now (MESITA-5421; local-time.ts availability); null or
     *  absent = no hours, read as closed. */
    timingX?: number | null;
  },
  distanceKm: number | null,
  hasAnchor: boolean,
  premierFactor: number,
  recipe: Recipe,
  growth?: { term?: GrowthTerm },
): RecipeScore {
  const google = googlePopularity(candidate, recipe.googleExp, growth?.term, recipe.starsExp);
  const popularity = google * foursquareBoost(
    candidate.foursquarePopularity,
    recipe.foursquareExponent,
  );
  const boost = premierBoost(premierFactor, recipe.premierExp);
  const offers = offersMultiplier(candidate.offerPoints, recipe.offersExp ?? 0);
  const timing = timingMultiplier(candidate.timingX, recipe.timingExp);
  let prox: number | null = null;
  if (recipe.halfKm !== null && recipe.distanceExp !== 0 && hasAnchor) {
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

// The Discovery signals (MESITA-2327): continuous scores, defined once and
// reused by the pipelines that name them. name_similarity left with the
// Mesita name vector (MESITA-2896/2900): Google's name is canonical.
//
//   description_similarity  Description · the Deep pipeline
//   proximity               Proximity · the recipe score (Catalog, Chat,
//                           the payment lanes) and the Social feed
//                           1 ÷ (1 + (d ÷ D)^e), MESITA-3015, MESITA-3083
//   popularity              Google popularity, scored in
//                           pipeline-signals-score.ts
//   recipeScore             Discovery ranking v2 (MESITA-4454): the Map,
//                           Catalog and Chat score, one recipe row per
//                           screen, mode and lane; `cutAndShuffle`
//                           builds Home's order
//
// The ranking v2 score lives in pipeline-signals-score.ts, the weave, the
// shuffle and the rank modes in pipeline-signals-weave.ts (MESITA-7049).
//
// A signal scores; it never excludes (that is a gate's job, area-score.ts).
// Each one states its own missing-data policy here, beside the formula, so a
// pipeline cannot quietly give a gap a meaning. Nothing in this file calls a
// network: a query vector arrives already embedded, and only a pipeline that
// uses a vector signal ever asks for one (lazy evaluation).

import { cosineSim, parseVector } from "../integrations/openai/embeddings-vector.ts";

const clamp01 = (n: number) => (n <= 0 ? 0 : n >= 1 ? 1 : n);

// ── Proximity ─────────────────────────────────────────────────────────────

/** THE HALF DISTANCE D (km, MESITA-3015): the Catalog pipeline's Proximity
 *  is ½ at D, whatever the exponent. Each recipe row carries its own
 *  (`halfKm`, pipeline-signals-score.ts); read it
 *  as the radius of "here", the distance that changes no decision: about
 *  half a kilometre on foot, two or three by car. */
export const PROXIMITY_HALF_KM_MIN = 0.1;
export const PROXIMITY_HALF_KM_MAX = 100;

/** THE DISTANCE EXPONENT e (MESITA-3083): a recipe row's `distanceExp`
 *  (absent reads this default, 1), 0–10 at one decimal (bounds below). At 1 the
 *  curve is the plain reciprocal: past D the credit is D ÷ d, twice as far
 *  is half, and with Popularity's cube root the three factors speak one
 *  language (8× the reviews = a ×2 plan = twice as close). Under 1 the far
 *  keeps its credit (a city-wide fame list); over 1 the curve is flat
 *  inside D and a cliff past it (the far is gone, however great). MESITA-3015
 *  had ruled "never an exponent knob"; Pato reversed it to keep every
 *  hyperparameter functional. */
export const PROXIMITY_EXPONENT_DEFAULT = 1;
/** 0 since MESITA-5172 (Pato): distance ignored, every place ½. */
export const PROXIMITY_EXPONENT_MIN = 0;
/** 10 since MESITA-5331 (Pato: "i want to set it to 6 when paying bill"); 5 before. */
export const PROXIMITY_EXPONENT_MAX = 10;

/**
 * proximity(d) = 1 ÷ (1 + (d ÷ D)^e), D the half distance, e the exponent
 * (MESITA-3015, MESITA-3083): 1 at the point, ½ at D whatever e is, never
 * 0. At e = 1: ⅓ at 2D, and past D only distance RATIOS order places, twice
 * as far is half the credit at any scale, so a place wins from twice as far
 * with 8× the reviews (Popularity's cube root) or a ×2 plan, and from five
 * times as far with 125× the reviews or a ×5 plan. Another city (100× the
 * distance) never tops Home; a walking city and a car city rank alike, D
 * being the only city-shaped number. It replaced the log curve
 * 1 ÷ (1 + ln(1 + (e − 1) · d ÷ h)) (MESITA-2909), which kept a famous
 * place 36 km away above an average one 5 km away. The Catalog pipeline
 * (Home), Chat, the payment lanes and the Social feed read it; the Map ranks
 * without Proximity and uses distance only as its screen (MESITA-2909). A distance that is not a
 * number cannot be placed, so it scores 0; so does any distance past the
 * point when D is not positive. A negative or non-finite exponent reads
 * the default.
 */
export function proximityFromDistance(
  distanceKm: number,
  halfKm: number,
  exponent: number = PROXIMITY_EXPONENT_DEFAULT,
): number {
  if (Number.isNaN(distanceKm) || distanceKm === Infinity) return 0;
  if (distanceKm <= 0) return 1;
  if (!(Number.isFinite(halfKm) && halfKm > 0)) return 0;
  const e = Number.isFinite(exponent) && exponent >= 0 ? exponent : PROXIMITY_EXPONENT_DEFAULT;
  return clamp01(1 / (1 + Math.pow(distanceKm / halfKm, e)));
}

// ── Description ───────────────────────────────────────────────────────────

/**
 * description_similarity: the query's meaning against the place's
 * precomputed summary embedding. Lazy by construction: it takes a vector a
 * pipeline has already chosen to compute, so the Map and Catalog (which do not use it)
 * never triggers an embedding call. Missing data: no candidate vector →
 * null, "cannot judge"; the Deep pipeline leaves such a place out rather
 * than ranking it as a mismatch.
 */
export function descriptionSimilarity(
  queryVector: number[],
  embedding: unknown,
): number | null {
  const v = parseVector(embedding);
  if (!v || v.length !== queryVector.length) return null;
  const cos = cosineSim(queryVector, v);
  return Number.isFinite(cos) ? clamp01(cos) : null;
}

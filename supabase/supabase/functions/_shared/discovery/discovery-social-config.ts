// `social` — Home › Social (MESITA-4572, MESITA-6938): the
// feed's ranking and page size, their bounds, defaults, normalizer and save
// check. Split from discovery-config.ts (MESITA-7032).

import { num } from "../core/config-coerce.ts";
import {
  PROXIMITY_EXPONENT_MAX,
  PROXIMITY_EXPONENT_MIN,
  PROXIMITY_HALF_KM_MAX,
  PROXIMITY_HALF_KM_MIN,
} from "./pipeline-signals.ts";

/** The Social feed's ranking and its page size (MESITA-7448). A place's likes preview takes no number: it is the three newest likes
 *  (MESITA-7428). */
export type SocialConfig = {
  /** Home › Social's ranking (MESITA-6938, MESITA-7448): score = Relevance ×
   *  Distance × Time, worked out in `socialScore`. Each has its half and its
   *  exponent on the lanes' own curve (MESITA-7452); distance has no radius
   *  and counts only at a point. */
  feedHalfFollowers: number;
  feedRelevanceExp: number;
  feedHalfKm: number;
  feedDistanceExp: number;
  feedHalfLifeHours: number;
  feedTimeExp: number;
  /** Events one load brings. */
  batch: number;
};
/** The lanes' half distance and exponent bounds, an hour to a year of
 *  half-life, and the feed table's Batch Size bounds. */
export const SOCIAL_FEED_BOUNDS = {
  feedHalfFollowers: { min: 1, max: 10_000_000, decimals: 0 },
  feedRelevanceExp: { min: 0, max: 10, decimals: 1 },
  feedHalfKm: { min: PROXIMITY_HALF_KM_MIN, max: PROXIMITY_HALF_KM_MAX, decimals: 2 },
  feedDistanceExp: { min: PROXIMITY_EXPONENT_MIN, max: PROXIMITY_EXPONENT_MAX, decimals: 1 },
  feedHalfLifeHours: { min: 1, max: 8760, decimals: 0 },
  feedTimeExp: { min: 0, max: 10, decimals: 1 },
  batch: { min: 1, max: 200, decimals: 0 },
} as const;
export type SocialFeedKey = keyof typeof SOCIAL_FEED_BOUNDS;
export const SOCIAL_FEED_KEYS = Object.keys(SOCIAL_FEED_BOUNDS) as SocialFeedKey[];
export const DEFAULT_SOCIAL: SocialConfig = {
  feedHalfFollowers: 1000,
  feedRelevanceExp: 1,
  // Pato 2026-12-14: "half distance de 10 y distance exponent de 3 sin
  // límite de radio"; the half-life starts at a day.
  feedHalfKm: 10,
  feedDistanceExp: 3,
  feedHalfLifeHours: 24,
  feedTimeExp: 2,
  batch: 20,
};

const roundTo = (v: number, decimals: number) => {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
};

export function normalizeSocialConfig(raw: unknown): SocialConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  const feed = (k: SocialFeedKey) => {
    const b = SOCIAL_FEED_BOUNDS[k];
    return roundTo(num(r[k], DEFAULT_SOCIAL[k], b.min, b.max), b.decimals);
  };
  return {
    feedHalfFollowers: feed("feedHalfFollowers"),
    feedRelevanceExp: feed("feedRelevanceExp"),
    feedHalfKm: feed("feedHalfKm"),
    feedDistanceExp: feed("feedDistanceExp"),
    feedHalfLifeHours: feed("feedHalfLifeHours"),
    feedTimeExp: feed("feedTimeExp"),
    batch: feed("batch"),
  };
}

/** Why a save's `social` is refused, or null. Each number is
 *  judged only when sent: inside its bounds, at most its decimals. The
 *  normalizer clamps a stored value; a save that asks for an out-of-range one
 *  is told so instead. */
export function socialConfigError(social: unknown): string | null {
  if (social === null || typeof social !== "object" || Array.isArray(social)) return null;
  const r = social as Record<string, unknown>;
  for (const k of SOCIAL_FEED_KEYS) {
    if (r[k] === undefined) continue;
    const { min, max, decimals } = SOCIAL_FEED_BOUNDS[k];
    const v = r[k];
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || roundTo(v, decimals) !== v) {
      return decimals === 0
        ? `social.${k} must be an integer ${min}-${max}`
        : `social.${k} must be a number ${min}-${max} with at most ${decimals} decimal${decimals === 1 ? "" : "s"}`;
    }
  }
  return null;
}

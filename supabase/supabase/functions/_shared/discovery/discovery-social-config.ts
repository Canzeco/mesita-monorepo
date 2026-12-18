// `social` — Home › Social (MESITA-4572, MESITA-6938): the
// feed's length and ranking, their bounds, defaults, normalizer and save
// check. Split from discovery-config.ts (MESITA-7032).

import { num } from "../core/config-coerce.ts";
import {
  PROXIMITY_EXPONENT_MAX,
  PROXIMITY_EXPONENT_MIN,
  PROXIMITY_HALF_KM_MAX,
  PROXIMITY_HALF_KM_MIN,
} from "./pipeline-signals.ts";

/** `latestEvents` is the Social feed's length; the other three rank it. A
 *  place's likes preview takes no number: it is the three newest likes
 *  (MESITA-7428). */
export type SocialConfig = {
  latestEvents: number;
  /** Home › Social's ranking at a point (MESITA-6938):
   *  score = (1/2)^(ageHours / feedHalfLifeHours) × Proximity, Proximity the
   *  lanes' own curve 1 ÷ (1 + (d ÷ feedHalfKm)^feedDistanceExp) with no
   *  radius. A city keeps its circle and orders by time alone. */
  feedHalfKm: number;
  feedDistanceExp: number;
  feedHalfLifeHours: number;
};
export const SOCIAL_LATEST_EVENTS_MIN = 1;
export const SOCIAL_LATEST_EVENTS_MAX = 500;
/** The feed's three ranking numbers (MESITA-6938): the lanes' half
 *  distance and exponent bounds, and an hour to a year of half-life. */
export const SOCIAL_FEED_BOUNDS = {
  feedHalfKm: { min: PROXIMITY_HALF_KM_MIN, max: PROXIMITY_HALF_KM_MAX, decimals: 2 },
  feedDistanceExp: { min: PROXIMITY_EXPONENT_MIN, max: PROXIMITY_EXPONENT_MAX, decimals: 1 },
  feedHalfLifeHours: { min: 1, max: 8760, decimals: 0 },
} as const;
export type SocialFeedKey = keyof typeof SOCIAL_FEED_BOUNDS;
export const SOCIAL_FEED_KEYS = Object.keys(SOCIAL_FEED_BOUNDS) as SocialFeedKey[];
export const DEFAULT_SOCIAL: SocialConfig = {
  latestEvents: 100,
  // Pato 2026-12-14: "half distance de 10 y distance exponent de 3 sin
  // límite de radio"; the half-life starts at a day.
  feedHalfKm: 10,
  feedDistanceExp: 3,
  feedHalfLifeHours: 24,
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
    latestEvents: Math.round(
      num(r.latestEvents, DEFAULT_SOCIAL.latestEvents, SOCIAL_LATEST_EVENTS_MIN, SOCIAL_LATEST_EVENTS_MAX),
    ),
    feedHalfKm: feed("feedHalfKm"),
    feedDistanceExp: feed("feedDistanceExp"),
    feedHalfLifeHours: feed("feedHalfLifeHours"),
  };
}

/** Why a save's `social` is refused, or null. Only the feed's three ranking
 *  numbers are judged, and only when sent: each a number inside its bounds,
 *  at most its decimals (the half-life a whole number of hours). The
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

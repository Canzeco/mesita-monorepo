// `social` — Home › Social (MESITA-4572, MESITA-5588, MESITA-6938): the
// feed's length and ranking, the likes preview's three numbers, their
// bounds, defaults, normalizer and save check. Split from
// discovery-config.ts (MESITA-7032).

import { num } from "../core/config-coerce.ts";
import {
  PROXIMITY_EXPONENT_MAX,
  PROXIMITY_EXPONENT_MIN,
  PROXIMITY_HALF_KM_MAX,
  PROXIMITY_HALF_KM_MIN,
} from "./pipeline-signals.ts";

/** `latestEvents` is the Social feed's length. The other three rank who
 *  shows in a place's likes preview (MESITA-5588):
 *  score = (1/2)^(ageHours / halfLifeHours) × log10(1 + min(followers, followerCap)),
 *  and a liker whose follower count was never read counts as
 *  `unknownFollowers`. The database reads the three through
 *  internal.place_like_ranking_params() when it ranks a place's likers
 *  (MESITA-5601). */
export type SocialConfig = {
  latestEvents: number;
  halfLifeHours: number;
  followerCap: number;
  unknownFollowers: number;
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
/** Whole numbers. The half-life runs from an hour to a year; the cap is at
 *  least 1 so the follower term is never zero for everyone; 0 unknown
 *  followers is allowed and scores such a like at zero. */
export const SOCIAL_LIKES_BOUNDS = {
  halfLifeHours: { min: 1, max: 8760 },
  followerCap: { min: 1, max: 10_000_000 },
  unknownFollowers: { min: 0, max: 100_000 },
} as const;
export type SocialLikesKey = keyof typeof SOCIAL_LIKES_BOUNDS;
export const SOCIAL_LIKES_KEYS = Object.keys(SOCIAL_LIKES_BOUNDS) as SocialLikesKey[];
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
  halfLifeHours: 48,
  followerCap: 10_000,
  unknownFollowers: 100,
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
  const likes = (k: SocialLikesKey) =>
    Math.round(num(r[k], DEFAULT_SOCIAL[k], SOCIAL_LIKES_BOUNDS[k].min, SOCIAL_LIKES_BOUNDS[k].max));
  const feed = (k: SocialFeedKey) => {
    const b = SOCIAL_FEED_BOUNDS[k];
    return roundTo(num(r[k], DEFAULT_SOCIAL[k], b.min, b.max), b.decimals);
  };
  return {
    latestEvents: Math.round(
      num(r.latestEvents, DEFAULT_SOCIAL.latestEvents, SOCIAL_LATEST_EVENTS_MIN, SOCIAL_LATEST_EVENTS_MAX),
    ),
    halfLifeHours: likes("halfLifeHours"),
    followerCap: likes("followerCap"),
    unknownFollowers: likes("unknownFollowers"),
    feedHalfKm: feed("feedHalfKm"),
    feedDistanceExp: feed("feedDistanceExp"),
    feedHalfLifeHours: feed("feedHalfLifeHours"),
  };
}

/** Why a save's `social` is refused, or null. Only the three likes keys are
 *  judged, and only when sent: each must be a whole number inside its
 *  bounds. The normalizer clamps a stored value; a save that asks for an
 *  out-of-range one is told so instead (MESITA-5588). */
export function socialLikesError(social: unknown): string | null {
  if (social === null || typeof social !== "object" || Array.isArray(social)) return null;
  const r = social as Record<string, unknown>;
  for (const k of SOCIAL_LIKES_KEYS) {
    if (r[k] === undefined) continue;
    const { min, max } = SOCIAL_LIKES_BOUNDS[k];
    const v = r[k];
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
      return `social.${k} must be an integer ${min}-${max}`;
    }
  }
  // The feed's ranking (MESITA-6938): a number inside its bounds, at most
  // its decimals (the half-life a whole number of hours).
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

// Home › Social's numbers (MESITA-4572), split from catalog.ts (MESITA-7206):
// the config's type, its bounds and labels, its defaults and the Save's
// refusal. catalog.ts re-exports every one, so importers read it there.

/** Mirrors SocialConfig and its bounds in _shared/discovery/discovery-social-config.ts.
 *  `latestEvents` is the Social feed's length. The other three rank who shows
 *  in a place's likes preview (MESITA-5588, edited here since MESITA-5693):
 *  score = (1/2)^(ageHours / halfLifeHours) × log10(1 + min(followers, followerCap)),
 *  and a liker whose follower count was never read counts as `unknownFollowers`. */
export type SocialConfig = {
  latestEvents: number;
  halfLifeHours: number;
  followerCap: number;
  unknownFollowers: number;
  /** Home › Social's ranking at a point (MESITA-6938):
   *  score = (1/2)^(age hours / feedHalfLifeHours) × Proximity. */
  feedHalfKm: number;
  feedDistanceExp: number;
  feedHalfLifeHours: number;
};
export const SOCIAL_LATEST_EVENTS_MIN = 1;
export const SOCIAL_LATEST_EVENTS_MAX = 500;
/** Whole numbers; the server's `SOCIAL_LIKES_BOUNDS`. */
export const SOCIAL_LIKES_BOUNDS = {
  halfLifeHours: { min: 1, max: 8760 },
  followerCap: { min: 1, max: 10_000_000 },
  unknownFollowers: { min: 0, max: 100_000 },
} as const;
export type SocialLikesKey = keyof typeof SOCIAL_LIKES_BOUNDS;
export const SOCIAL_LIKES_KEYS = Object.keys(SOCIAL_LIKES_BOUNDS) as SocialLikesKey[];
/** The Social card's column labels, and the names its refusals use. */
export const SOCIAL_LIKES_LABELS: Record<SocialLikesKey, string> = {
  halfLifeHours: "Like half-life (h)",
  followerCap: "Follower cap",
  unknownFollowers: "Followers when unknown",
};
/** The server's `SOCIAL_FEED_BOUNDS` (MESITA-6938): the lanes' Proximity
 *  bounds and a whole number of hours. */
export const SOCIAL_FEED_BOUNDS = {
  feedHalfKm: { min: 0.1, max: 100, decimals: 2 },
  feedDistanceExp: { min: 0, max: 10, decimals: 1 },
  feedHalfLifeHours: { min: 1, max: 8760, decimals: 0 },
} as const;
export type SocialFeedKey = keyof typeof SOCIAL_FEED_BOUNDS;
export const SOCIAL_FEED_KEYS = Object.keys(SOCIAL_FEED_BOUNDS) as SocialFeedKey[];
export const SOCIAL_FEED_LABELS: Record<SocialFeedKey, string> = {
  feedHalfKm: "Half distance (km)",
  feedDistanceExp: "Distance exponent",
  feedHalfLifeHours: "Event half-life (h)",
};
export const DEFAULT_SOCIAL: SocialConfig = {
  latestEvents: 100,
  halfLifeHours: 48,
  followerCap: 10_000,
  unknownFollowers: 100,
  feedHalfKm: 10,
  feedDistanceExp: 3,
  feedHalfLifeHours: 24,
};

/** Why a Social save is refused before it is sent, or null: each likes
 *  parameter must be a whole number inside its bounds. The server refuses
 *  the same values (`socialLikesError`); this one names the field as the
 *  box does. A loaded value is clamped by `coerceConfig` instead. */
export function socialLikesError(social: SocialConfig): string | null {
  for (const k of SOCIAL_LIKES_KEYS) {
    const { min, max } = SOCIAL_LIKES_BOUNDS[k];
    const v: unknown = social?.[k];
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
      return `${SOCIAL_LIKES_LABELS[k]} must be a whole number from ${min} to ${max}`;
    }
  }
  for (const k of SOCIAL_FEED_KEYS) {
    const { min, max, decimals } = SOCIAL_FEED_BOUNDS[k];
    const v: unknown = social?.[k];
    const f = 10 ** decimals;
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || Math.round(v * f) / f !== v) {
      return decimals === 0
        ? `${SOCIAL_FEED_LABELS[k]} must be a whole number from ${min} to ${max}`
        : `${SOCIAL_FEED_LABELS[k]} must be from ${min} to ${max}, at most ${decimals} decimal${decimals === 1 ? "" : "s"}`;
    }
  }
  return null;
}

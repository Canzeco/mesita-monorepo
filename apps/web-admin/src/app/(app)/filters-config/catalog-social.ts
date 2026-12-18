// Home › Social's numbers (MESITA-4572), split from catalog.ts (MESITA-7206):
// the config's type, its bounds and labels, its defaults and the Save's
// refusal. catalog.ts re-exports every one, so importers read it there.

/** Mirrors SocialConfig and its bounds in _shared/discovery/discovery-social-config.ts.
 *  `latestEvents` is the Social feed's length; the other three rank it. A
 *  place's likes preview is its three newest likes, with no number
 *  (MESITA-7428). */
export type SocialConfig = {
  latestEvents: number;
  /** Home › Social's ranking at a point (MESITA-6938):
   *  score = (1/2)^(age hours / feedHalfLifeHours) × Proximity. */
  feedHalfKm: number;
  feedDistanceExp: number;
  feedHalfLifeHours: number;
};
export const SOCIAL_LATEST_EVENTS_MIN = 1;
export const SOCIAL_LATEST_EVENTS_MAX = 500;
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
  feedHalfKm: 10,
  feedDistanceExp: 3,
  feedHalfLifeHours: 24,
};

/** Why a Social save is refused before it is sent, or null: each ranking
 *  number must be inside its bounds. The server refuses the same values
 *  (`socialConfigError`); this one names the field as the box does. A loaded value is clamped by `coerceConfig` instead. */
export function socialConfigError(social: SocialConfig): string | null {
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

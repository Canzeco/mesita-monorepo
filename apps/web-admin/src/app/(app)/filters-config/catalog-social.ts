// Home › Social's numbers (MESITA-4572), split from catalog.ts (MESITA-7206):
// the config's type, its bounds and labels, its defaults and the Save's
// refusal. catalog.ts re-exports every one, so importers read it there.

/** Mirrors SocialConfig and its bounds in _shared/discovery/discovery-social-config.ts.
 *  The Social feed's ranking and its page size (MESITA-7448). A place's likes preview is its three newest likes, with no number
 *  (MESITA-7428). */
export type SocialConfig = {
  /** Home › Social's ranking (MESITA-6938, MESITA-7448): score = Relevance ×
   *  Distance × Time. */
  feedHalfFollowers: number;
  feedRelevanceExp: number;
  feedHalfKm: number;
  feedDistanceExp: number;
  feedHalfLifeHours: number;
  feedTimeExp: number;
  /** Events one load brings. */
  batch: number;
};
/** The server's `SOCIAL_FEED_BOUNDS` (MESITA-6938): the lanes' Proximity
 *  bounds, a whole number of hours, and the feed table's Batch Size bounds. */
export const SOCIAL_FEED_BOUNDS = {
  feedHalfFollowers: { min: 1, max: 10_000_000, decimals: 0 },
  feedRelevanceExp: { min: 0, max: 10, decimals: 1 },
  feedHalfKm: { min: 0.1, max: 100, decimals: 2 },
  feedDistanceExp: { min: 0, max: 10, decimals: 1 },
  feedHalfLifeHours: { min: 1, max: 8760, decimals: 0 },
  feedTimeExp: { min: 0, max: 10, decimals: 1 },
  batch: { min: 1, max: 200, decimals: 0 },
} as const;
export type SocialFeedKey = keyof typeof SOCIAL_FEED_BOUNDS;
export const SOCIAL_FEED_KEYS = Object.keys(SOCIAL_FEED_BOUNDS) as SocialFeedKey[];
export const SOCIAL_FEED_LABELS: Record<SocialFeedKey, string> = {
  feedHalfFollowers: "Half User Relevance (followers)",
  feedRelevanceExp: "User Relevance Exponent",
  feedHalfKm: "Half Distance (km)",
  feedDistanceExp: "Distance Exponent",
  feedHalfLifeHours: "Half Time (h)",
  feedTimeExp: "Time Exponent",
  batch: "Batch Size",
};
export const DEFAULT_SOCIAL: SocialConfig = {
  feedHalfFollowers: 1000,
  feedRelevanceExp: 1,
  feedHalfKm: 10,
  feedDistanceExp: 3,
  feedHalfLifeHours: 24,
  feedTimeExp: 2,
  batch: 20,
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

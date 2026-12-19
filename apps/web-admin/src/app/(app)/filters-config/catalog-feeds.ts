// The feed table (MESITA-7432), the console's twin of
// _shared/discovery/discovery-feed-params.ts: one row per feed, the same eleven
// numbers on each, stored at `params.feeds`. The defaults and bounds are the
// server's text (discovery-bounds.contract.test.ts pins them equal).

import { asRecord } from "@/lib/config-coerce";
import { FEED_KEYS, type FeedKey } from "./discovery-feeds";

export type FeedParams = {
  /** Half distance (km): where Proximity reads one half. */
  halfKm: number;
  /** Exponents; 0 = the factor is off. */
  distance: number;
  timing: number;
  google: number;
  /** The power of stars inside Google, stars ^ this × reviews. */
  googleStars: number;
  foursquare: number;
  /** Commerce = 1 + this × commerce points; 0 = off. */
  commerce: number;
  /** What a Premier slot multiplies a Premier place's score by; 1 = off. */
  premier: number;
  /** One Premier slot after every this many regular places; 0 = none. */
  premierEvery: number;
  /** The shuffle inside each page; 0 = the ranked order. */
  temperature: number;
  /** Places per page, Premier slots included. */
  batch: number;
};
export type FeedField = keyof FeedParams;
export type Feeds = Record<FeedKey, FeedParams>;

/** Pato's table, 2026-12-18. */
export const DEFAULT_FEEDS: Feeds = {
  proximity: { halfKm: 3, distance: 2, timing: 2, google: 0.33, googleStars: 2, foursquare: 20, commerce: 0, premier: 2, premierEvery: 1, temperature: 0.5, batch: 20 },
  map: { halfKm: 3, distance: 0, timing: 0.5, google: 0.33, googleStars: 2, foursquare: 20, commerce: 0, premier: 2, premierEvery: 1, temperature: 0, batch: 20 },
  city: { halfKm: 3, distance: 0, timing: 0.5, google: 0.33, googleStars: 2, foursquare: 20, commerce: 0, premier: 2, premierEvery: 1, temperature: 0, batch: 20 },
  credits: { halfKm: 0.5, distance: 5, timing: 0, google: 0, googleStars: 2, foursquare: 0, commerce: 5, premier: 1, premierEvery: 0, temperature: 0, batch: 20 },
  pay: { halfKm: 0.5, distance: 5, timing: 0, google: 0, googleStars: 2, foursquare: 0, commerce: 10, premier: 1, premierEvery: 0, temperature: 0, batch: 20 },
};

export const FEED_BOUNDS: Record<FeedField, { min: number; max: number; decimals: number }> = {
  halfKm: { min: 0.1, max: 100, decimals: 2 },
  distance: { min: 0, max: 10, decimals: 1 },
  timing: { min: 0, max: 10, decimals: 2 },
  google: { min: 0, max: 1, decimals: 2 },
  googleStars: { min: 0, max: 5, decimals: 1 },
  foursquare: { min: 0, max: 40, decimals: 2 },
  commerce: { min: 0, max: 10, decimals: 1 },
  premier: { min: 1, max: 10, decimals: 2 },
  premierEvery: { min: 0, max: 10, decimals: 0 },
  temperature: { min: 0, max: 5, decimals: 2 },
  batch: { min: 1, max: 200, decimals: 0 },
};

/** One value: absent, blank or not a number → the fallback; out of bounds →
 *  clamped; rounded to the field's decimals either way. */
export function bounds(raw: unknown, fallback: number, b: { min: number; max: number; decimals: number }): number {
  const factor = 10 ** b.decimals;
  const n = typeof raw === "number" ? raw : raw === undefined || raw === null || raw === "" ? Number.NaN : Number(raw);
  const v = Number.isFinite(n) ? Math.min(b.max, Math.max(b.min, n)) : fallback;
  return Math.round(v * factor) / factor;
}

/** `params.feeds`. Mirrors `normalizeSignalParams`: a missing row or number
 *  reads the table. */
export function coerceFeeds(raw: unknown): Feeds {
  const stored = asRecord(raw);
  const feeds = {} as Feeds;
  for (const feed of FEED_KEYS) {
    const v = asRecord(stored[feed]);
    const row = {} as FeedParams;
    for (const f of Object.keys(FEED_BOUNDS) as FeedField[]) row[f] = bounds(v[f], DEFAULT_FEEDS[feed][f], FEED_BOUNDS[f]);
    feeds[feed] = row;
  }
  return feeds;
}

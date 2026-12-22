// THE FEED TABLE — `params.feeds` (MESITA-7432): five rows, the same eleven
// numbers on each. Every number acts on every row, and 0 turns a factor off
// (Premier ×1 and Premier every 0 are off too).
//
//   Score = Proximity × Timing × Google × Foursquare × Commerce
//   A Premier slot picks by Score × Premier.
//
// It replaced `params.recipes` (ten lane rows) and `params.mix`, which stay in
// the stored config, unread, until a migration deletes them. The score is
// pipeline-signals-score.ts; the order (slots, pages, shuffle) is
// feed-order.ts.

import { asRecord } from "../core/config-coerce.ts";
import { FEED_KEYS, type FeedKey } from "./discovery-feeds.ts";
import type { Recipe } from "./pipeline-signals-score.ts";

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

/** The stored ranking numbers every list reads. */
export type SignalParams = { feeds: Feeds };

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

export const DEFAULT_SIGNAL_PARAMS: SignalParams = { feeds: DEFAULT_FEEDS };

type HasFeeds = { params: Partial<SignalParams> };

/** One feed's row, or the table's when a cfg predates it. */
export function feedRow(feed: FeedKey, cfg: HasFeeds): FeedParams {
  return cfg.params?.feeds?.[feed] ?? DEFAULT_FEEDS[feed];
}

/** PREMIER HIDDEN (Admin console › Capabilities, MESITA-7700): every feed's
 *  row with Premier at ×1 and no slot, so a place's Premier tier moves no
 *  score and takes no slot (feed-order.ts gives a slot only above ×1). The
 *  stored rows are untouched: the switch back on serves them again. */
export function withoutPremier<C extends HasFeeds>(cfg: C): C {
  const feeds = Object.fromEntries(
    FEED_KEYS.map((k) => [k, { ...feedRow(k, cfg), premier: 1, premierEvery: 0 }]),
  ) as Feeds;
  return { ...cfg, params: { ...cfg.params, feeds } };
}

/** Which pick a place came from. Both score with the same numbers; a Premier
 *  slot also multiplies by Premier. */
export type FeedSlot = "regular" | "premier";

/** The score's numbers for one feed. A null `halfKm` is no Proximity. */
export function feedRecipe(feed: FeedKey, slot: FeedSlot, cfg: HasFeeds): Recipe {
  const r = feedRow(feed, cfg);
  return {
    halfKm: r.distance > 0 ? r.halfKm : null,
    distanceExp: r.distance,
    googleExp: r.google,
    starsExp: r.googleStars,
    foursquareExponent: r.foursquare,
    premierExp: slot === "premier" ? 1 : 0,
    commerceFactor: r.commerce,
    timingExp: r.timing,
  };
}

/** A place's lane on the wire (`laneOf`): its feed, or its feed's Premier slot. */
export type FeedLane = FeedKey | `${FeedKey}Premier`;
export const premierLane = (feed: FeedKey): FeedLane => `${feed}Premier`;
export const FEED_LANES: readonly FeedLane[] = FEED_KEYS.flatMap((k) => [k, premierLane(k)]);

/** Told about every stored value the normalizer could not keep as is: out
 *  of bounds (clamped) or not a number. `key` is the dotted path. */
export type OnClamp = (key: string, raw: unknown) => void;

/** One bounded value: absent → the fallback, silently; not a number (null
 *  included) → the fallback, reported; out of bounds → clamped, reported. */
function bounded(raw: unknown, fallback: number, b: { min: number; max: number; decimals: number }, key: string, onClamp?: OnClamp): number {
  if (raw === undefined) return fallback;
  const n = typeof raw === "number" ? raw : (raw === null || raw === "" ? Number.NaN : Number(raw));
  if (!Number.isFinite(n)) {
    onClamp?.(key, raw);
    return fallback;
  }
  if (n < b.min || n > b.max) onClamp?.(key, raw);
  const f = 10 ** b.decimals;
  return Math.round(Math.min(b.max, Math.max(b.min, n)) * f) / f;
}

/** `params.feeds`, rebuilt field by field; a missing row or number reads the table. */
export function normalizeSignalParams(raw: unknown, onClamp?: OnClamp): SignalParams {
  const stored = asRecord(asRecord(raw).feeds);
  const feeds = {} as Feeds;
  for (const feed of FEED_KEYS) {
    const v = asRecord(stored[feed]);
    const row = {} as FeedParams;
    for (const f of Object.keys(FEED_BOUNDS) as FeedField[]) {
      row[f] = bounded(v[f], DEFAULT_FEEDS[feed][f], FEED_BOUNDS[f], `params.feeds.${feed}.${f}`, onClamp);
    }
    feeds[feed] = row;
  }
  return { feeds };
}

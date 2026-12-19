// Discovery config — the console's twin of `_shared/discovery/discovery-config.ts`.
//
// Live HTML: ONE page of cards (MESITA-2327): Feeds, Map, Search bars,
// Social. Family membership stays on Categories.
//
// `coerceConfig` mirrors `normalizeDiscoveryConfig` key for key. Under
// `params` and `map` it spreads the raw object and overlays the typed keys
// (H-2, MESITA-4454), so a key this build does not know (a newer build's, or
// a retired one waiting for its migration) survives a read and a Save. The
// EF twin's discovery-config.test.ts reads this file to pin it.
//
// RETIRED WITH THE SWIPE DECK (MESITA-2328): `weights`, `weightsByMode`,
// `engines`, the `swipe` slice and the deck's numbers on `params`. They are
// dropped on the next Save, never renamed.
//
// RETIRED WITH LIST-PLACES' LISTED LANES (MESITA-2337): the operator
// `filters`. Nothing read them once those lanes went; dropped on the next
// Save, like the deck's keys.

import { asRecord, num } from "@/lib/config-coerce";
import { bounds, coerceFeeds, DEFAULT_FEEDS, type Feeds } from "./catalog-feeds";
import {
  DEFAULT_SOCIAL,
  SOCIAL_FEED_BOUNDS,
  type SocialConfig,
} from "./catalog-social";

/** The ranking numbers: the feed table. Mirrors SignalParams in
 *  _shared/discovery/discovery-feed-params.ts. The old `recipes` and `mix`
 *  ride along unread until a migration deletes them (MESITA-7432). */
export type SignalParams = { feeds: Feeds };

export type NameFastConfig = {
  /** Redundant with count on Fast — one source. Locked together. */
  googleCount: number;
  count: number;
};

export type NameDeepConfig = {
  /** Google Autocomplete cap. Independent query. */
  autoCount: number;
  /** Google Text Search cap. Independent query. */
  googleCount: number;
};

export type NameConfig = {
  fast: NameFastConfig;
  deep: NameDeepConfig;
  /** Word's Locations on the consumer bar (MESITA-2319). */
  locations: boolean;
  /** Word's idle seconds before the one search runs (MESITA-2322). */
  idleSec: number;
  /** Business › Places' search caps (MESITA-2322). */
  admin: NameAdminConfig;
};

export type NameAdminConfig = {
  autoCount: number;
  textCount: number;
  emptyQuery: boolean;
};

export type GeneralConfig = {
  /**
   * The post-Google wipe. Active is `business_state === "OPERATIONAL"` on
   * Mesita, Google's `businessStatus` on a Google-only row. Unknown does not
   * clear it. Mirrors `_shared/discovery/discovery-general-gate.ts`.
   */
  requireActive: boolean;
  /** Home draws the temporary score overlay on each row's photo
   *  (MESITA-4757). Display only. Mirrors GeneralConfig.showScores. */
  showScores: boolean;
  // `minReviews` retired (MESITA-2702), `map.googleMinReviews` too (MESITA-2721).
};

// `premier`, the business plan prices (MESITA-3043), retired with the plans
// (MESITA-5423): Mesita never bills a place. A stored key is ignored.

export type DiscoveryConfig = {
  params: SignalParams;
  general: GeneralConfig;
  map: MapConfig;
  name: NameConfig;
  deep: DeepConfig;
  chat: { prompt: string };
  /** Home › Social (MESITA-4572). Mirrors SocialConfig. */
  social: SocialConfig;
};

// The feed table's types, bounds and defaults live in catalog-feeds.ts
// (MESITA-7432); importers still read them here.
export { DEFAULT_FEEDS, FEED_BOUNDS, type FeedField, type FeedParams, type Feeds } from "./catalog-feeds";

// Home › Social's config, bounds, labels and defaults live in
// catalog-social.ts (MESITA-7206); importers still read them here.
export * from "./catalog-social";

/** Mirrors DeepConfig in _shared/discovery/discovery-config.ts (MESITA-2327). */
export type DeepConfig = { limit: number; minSimilarity: number };
export const DEEP_LIMIT_MIN = 1;
export const DEEP_LIMIT_MAX = 20;
export const DEFAULT_DEEP: DeepConfig = { limit: 5, minSimilarity: 0 };

/** Timing's periods (MESITA-5421), designed with Pato: hours in each period
 *  after this hour, p1 to p4 (the fourth powers 1 to 4); p0 is this hour, read as
 *  open or closed. ADMIN TWIN of local-time.ts TIMING_PERIOD_HOURS and
 *  public.discovery_timing_periods(); timing-weights.test.ts pins them
 *  equal. Shown, not edited. */
export const TIMING_PERIOD_HOURS: readonly number[] = [1, 16, 81, 256];
/** Mirrors MAP_PLACES_SHOWN_* in _shared/discovery/discovery-map-config.ts (MESITA-2713, MESITA-2909). */
export const MAP_PLACES_SHOWN_MIN = 1;
export const MAP_PLACES_SHOWN_MAX = 200;
const MAP_PLACES_SHOWN_DEFAULT = 50;
/** Mirrors MAP_DOTS_SHOWN_* in _shared/discovery/discovery-map-config.ts (MESITA-3980). */
export const MAP_DOTS_SHOWN_MIN = 0;
export const MAP_DOTS_SHOWN_MAX = 1000;
const MAP_DOTS_SHOWN_DEFAULT = 200;
/** Mirrors MAP_RELOAD_IDLE_SEC_* in _shared/discovery/discovery-map-config.ts. */
export const MAP_RELOAD_IDLE_SEC_MIN = 0.5;
export const MAP_RELOAD_IDLE_SEC_MAX = 10;
const MAP_RELOAD_IDLE_SEC_DEFAULT = 1.5;
/** Mirrors MAP_RELOAD_MIN_VIEWPORT_PCT_* in _shared/discovery/discovery-map-config.ts (MESITA-2732). */
export const MAP_RELOAD_MIN_VIEWPORT_PCT_MIN = 0;
export const MAP_RELOAD_MIN_VIEWPORT_PCT_MAX = 50;
const MAP_RELOAD_MIN_VIEWPORT_PCT_DEFAULT = 15;

export type MapConfig = {
  /** The Map reloads when it rests, at most once every this many seconds
   *  (MESITA-2444). */
  reloadIdleSec: number;
  /** Min share of the last-reload screen a guest move must cover before
   *  rest-reload (MESITA-2732). 0 = any move. */
  reloadMinViewportPct: number;
  // The source switches `mesitaPopular` / `mesitaClosest` retired (MESITA-2909).
  // `radiusKm` retired (MESITA-3086): the Map's radius is the screen's.
  // `proximityWeight` / `popularityWeight` retired (MESITA-2722).
  /** The Map's most pins, 1..200, default 50 (MESITA-2713, MESITA-2909). */
  placesShown: number;
  /** The Map's marks in all, 0..1000, default 200 (MESITA-3980): the top
   *  `placesShown` are pins with cards, the rest up to this many small dots. */
  dotsShown: number;
  // `selectedFactor` (the Selected boost) retired with Selected (MESITA-2925):
  // Premier's factor is the paid tier, no knob; the next Save drops it.
};

/** Name lane caps. */
export const NAME_LANE_COUNT_MAX = 20;
const NAME_FAST_COUNT_DEFAULT = 5;
const NAME_GOOGLE_COUNT_DEFAULT = 3;

/** Mirrors CHAT_PROMPT_MAX in _shared/discovery/discovery-config.ts. */
export const CHAT_PROMPT_MAX = 12_000;

export const DEFAULT_MAP: MapConfig = {
  reloadIdleSec: MAP_RELOAD_IDLE_SEC_DEFAULT,
  reloadMinViewportPct: MAP_RELOAD_MIN_VIEWPORT_PCT_DEFAULT,
  placesShown: MAP_PLACES_SHOWN_DEFAULT,
  dotsShown: MAP_DOTS_SHOWN_DEFAULT,
};

const DEFAULT_NAME_FAST: NameFastConfig = {
  googleCount: NAME_FAST_COUNT_DEFAULT,
  count: NAME_FAST_COUNT_DEFAULT,
};

const DEFAULT_NAME_DEEP: NameDeepConfig = {
  autoCount: NAME_GOOGLE_COUNT_DEFAULT,
  googleCount: NAME_GOOGLE_COUNT_DEFAULT,
};

/** Mirrors NAME_IDLE_SEC_* / NAME_ADMIN_* in _shared/discovery/discovery-name-config.ts. */
export const NAME_IDLE_SEC_MIN = 0.3;
export const NAME_IDLE_SEC_MAX = 5;
export const NAME_ADMIN_TEXT_MAX = 20;

export const DEFAULT_NAME_ADMIN: NameAdminConfig = {
  autoCount: 0,
  textCount: NAME_ADMIN_TEXT_MAX,
  emptyQuery: true,
};

export const DEFAULT_NAME: NameConfig = {
  fast: DEFAULT_NAME_FAST,
  deep: DEFAULT_NAME_DEEP,
  locations: true,
  idleSec: 1,
  admin: DEFAULT_NAME_ADMIN,
};

export const DEFAULT_GENERAL: GeneralConfig = {
  requireActive: true,
  // Off unless the Score overlay switch is on (MESITA-6748).
  showScores: false,
};

/** Mirrors DEFAULT_SIGNAL_PARAMS. */
const DEFAULT_SIGNAL_PARAMS: SignalParams = { feeds: DEFAULT_FEEDS };

export const DEFAULT_CONFIG: DiscoveryConfig = {
  params: DEFAULT_SIGNAL_PARAMS,
  general: DEFAULT_GENERAL,
  map: DEFAULT_MAP,
  name: DEFAULT_NAME,
  deep: DEFAULT_DEEP,
  chat: { prompt: "" },
  social: DEFAULT_SOCIAL,
};

/**
 * Tolerant read of whatever the EF returned, rebuilt key by key exactly like
 * `normalizeDiscoveryConfig`: a retired top-level key (`weights`,
 * `weightsByMode`, `engines`, `swipe`, MESITA-2328; `filters`, MESITA-2337)
 * is not carried into the next Save. Under `params` and `map` the raw object
 * is spread first and the typed keys overlaid (H-2, MESITA-4454): an unknown
 * key there is kept, never dropped by a Save.
 */
export function coerceConfig(raw: unknown): DiscoveryConfig {
  const r = asRecord(raw);

  return {
    params: { ...asRecord(r.params), feeds: coerceFeeds(asRecord(r.params).feeds) },
    general: coerceGeneral(r.general),
    map: { ...asRecord(r.map), ...coerceMap(r.map) },
    name: coerceName(r.name),
    deep: coerceDeep(r.deep),
    chat: {
      prompt: typeof (r.chat as { prompt?: unknown } | undefined)?.prompt === "string"
        ? (r.chat as { prompt: string }).prompt.slice(0, CHAT_PROMPT_MAX)
        : DEFAULT_CONFIG.chat.prompt,
    },
    social: coerceSocial(r.social),
  };
}

function coerceSocial(raw: unknown): SocialConfig {
  const s = asRecord(raw);
  return {
    feedHalfFollowers: bounds(s.feedHalfFollowers, DEFAULT_SOCIAL.feedHalfFollowers, SOCIAL_FEED_BOUNDS.feedHalfFollowers),
    feedRelevanceExp: bounds(s.feedRelevanceExp, DEFAULT_SOCIAL.feedRelevanceExp, SOCIAL_FEED_BOUNDS.feedRelevanceExp),
    feedHalfKm: bounds(s.feedHalfKm, DEFAULT_SOCIAL.feedHalfKm, SOCIAL_FEED_BOUNDS.feedHalfKm),
    feedDistanceExp: bounds(s.feedDistanceExp, DEFAULT_SOCIAL.feedDistanceExp, SOCIAL_FEED_BOUNDS.feedDistanceExp),
    feedHalfLifeHours: bounds(s.feedHalfLifeHours, DEFAULT_SOCIAL.feedHalfLifeHours, SOCIAL_FEED_BOUNDS.feedHalfLifeHours),
    feedTimeExp: bounds(s.feedTimeExp, DEFAULT_SOCIAL.feedTimeExp, SOCIAL_FEED_BOUNDS.feedTimeExp),
    batch: bounds(s.batch, DEFAULT_SOCIAL.batch, SOCIAL_FEED_BOUNDS.batch),
  };
}

function coerceGeneral(raw: unknown): GeneralConfig {
  const g = (raw ?? {}) as Record<string, unknown>;
  return {
    requireActive:
      typeof g.requireActive === "boolean"
        ? g.requireActive
        : DEFAULT_GENERAL.requireActive,
    showScores:
      typeof g.showScores === "boolean" ? g.showScores : DEFAULT_GENERAL.showScores,
  };
}

function coerceDeep(raw: unknown): DeepConfig {
  const d = (raw ?? {}) as Record<string, unknown>;
  return {
    limit: Math.round(num(d.limit, DEFAULT_DEEP.limit, DEEP_LIMIT_MIN, DEEP_LIMIT_MAX)),
    minSimilarity: Math.round(num(d.minSimilarity, DEFAULT_DEEP.minSimilarity, 0, 1) * 100) / 100,
  };
}

function coerceName(raw: unknown): NameConfig {
  const n = (raw ?? {}) as Record<string, unknown>;
  const fast = (n.fast ?? {}) as Record<string, unknown>;
  const deep = (n.deep ?? {}) as Record<string, unknown>;
  const fastCount = Math.round(
    num(fast.count, DEFAULT_NAME_FAST.count, 0, NAME_LANE_COUNT_MAX),
  );
  return {
    fast: {
      googleCount: Math.round(
        num(fast.googleCount ?? fast.count, fastCount, 0, NAME_LANE_COUNT_MAX),
      ),
      count: fastCount,
    },
    deep: {
      autoCount: Math.round(
        num(deep.autoCount, DEFAULT_NAME_DEEP.autoCount, 0, NAME_LANE_COUNT_MAX),
      ),
      googleCount: Math.round(
        num(deep.googleCount, DEFAULT_NAME_DEEP.googleCount, 0, NAME_LANE_COUNT_MAX),
      ),
    },
    locations: typeof n.locations === "boolean" ? n.locations : DEFAULT_NAME.locations,
    idleSec:
      Math.round(num(n.idleSec, DEFAULT_NAME.idleSec, NAME_IDLE_SEC_MIN, NAME_IDLE_SEC_MAX) * 10) /
      10,
    admin: coerceNameAdmin(n.admin),
  };
}

function coerceNameAdmin(raw: unknown): NameAdminConfig {
  const a = (raw ?? {}) as Record<string, unknown>;
  return {
    autoCount: Math.round(num(a.autoCount, DEFAULT_NAME_ADMIN.autoCount, 0, NAME_LANE_COUNT_MAX)),
    textCount: Math.round(num(a.textCount, DEFAULT_NAME_ADMIN.textCount, 1, NAME_ADMIN_TEXT_MAX)),
    emptyQuery: typeof a.emptyQuery === "boolean" ? a.emptyQuery : DEFAULT_NAME_ADMIN.emptyQuery,
  };
}

function coerceMap(raw: unknown): MapConfig {
  const m = (raw ?? {}) as Record<string, unknown>;
  return {
    reloadIdleSec:
      Math.round(
        num(m.reloadIdleSec, DEFAULT_MAP.reloadIdleSec, MAP_RELOAD_IDLE_SEC_MIN, MAP_RELOAD_IDLE_SEC_MAX) * 100,
      ) / 100,
    reloadMinViewportPct:
      Math.round(
        num(
          m.reloadMinViewportPct,
          DEFAULT_MAP.reloadMinViewportPct,
          MAP_RELOAD_MIN_VIEWPORT_PCT_MIN,
          MAP_RELOAD_MIN_VIEWPORT_PCT_MAX,
        ) * 10,
      ) / 10,
    // Rebuilt key by key: a retired key (`googlePull`, `pinCount`, `supers`,
    // the reload km/sec pair, the 20/40/60 stops, `googleFill`, the four
    // source switches, `catalogPlacesShown`, and since MESITA-3086
    // `radiusKm`) is dropped on the next save.
    placesShown: Math.round(
      num(m.placesShown, DEFAULT_MAP.placesShown, MAP_PLACES_SHOWN_MIN, MAP_PLACES_SHOWN_MAX),
    ),
    dotsShown: Math.round(
      num(m.dotsShown, DEFAULT_MAP.dotsShown, MAP_DOTS_SHOWN_MIN, MAP_DOTS_SHOWN_MAX),
    ),
  };
}

// ── What each card saves (MESITA-4454) ─────────────────────────────────────
// The slices and how they are laid live in catalog-slices.ts (MESITA-7206).
export { type DiscoverySlice, laySlices, sameSlices } from "./catalog-slices";

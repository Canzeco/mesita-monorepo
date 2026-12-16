// Discovery config — the console's twin of `_shared/discovery/discovery-config.ts`.
//
// Live HTML: ONE page of seven cards (MESITA-2327): Score overlay, Lanes,
// Timing periods, Feeds, Map, Search bars, Social. Source,
// pipeline, signal and gate facts live in discovery-surface.ts, a tested copy
// of the Edge Function model. Family membership stays on Atlas.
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

/** Home's two modes (MESITA-5176): Nearby and Popular; Family is gone
 *  (MESITA-5181). Mirrors RankMode in _shared/discovery/pipeline-signals-weave.ts. */
export type RankMode = "nearby" | "popular";

/** One recipe row (MESITA-5030). `coerceRecipes` gives every key a number:
 *  a missing one reads the default table. The Map's rows store `halfKm` and
 *  `distanceExp` but nothing scores them (no Proximity there); `premierExp` is
 *  0 on every Organic row; `offersExp` is 0 except on Pay and Prepay.
 *  Mirrors Recipe in _shared/discovery/pipeline-signals-score.ts. */
export type Recipe = {
  halfKm: number;
  distanceExp: number;
  googleExp: number;
  /** Google Stars exponent (MESITA-6911): the power of stars inside Google, stars^this × reviews. Stored as `starsExp`. */
  starsExp: number;
  foursquareExponent: number;
  premierExp: number;
  offersExp: number;
  /** Timing exponent (MESITA-5250, MESITA-5421): score × Rush now ^ this,
   *  Rush now the average of five periods read from this hour (an average
   *  hour = 1). 0 = off. */
  timingExp: number;
  /** A lane's batch per weave (MESITA-4517); the Map's lanes too since
   *  MESITA-5151. A row stored before then reads the default table's. */
  batch: number;
};

/** Every Recipe key, once (MESITA-5151). The Lanes box owns every key,
 *  `batch` too since MESITA-5262 (Pato: "batch size must also be defined
 *  here in the table. it must be the first parameter"). A key added to Recipe
 *  must be added here or this file fails to compile, so no key is left
 *  without a box. */
export const RECIPE_KEYS = [
  "halfKm",
  "distanceExp",
  "googleExp",
  "starsExp",
  "foursquareExponent",
  "premierExp",
  "offersExp",
  "timingExp",
  "batch",
] as const satisfies readonly (keyof Recipe)[];
type MissingRecipeKey = Exclude<keyof Recipe, (typeof RECIPE_KEYS)[number]>;
const _everyRecipeKey: MissingRecipeKey extends never ? true : never = true;
void _everyRecipeKey;
/** The Lanes box's keys: every number in a lane, its batch first in the table. */
export const LANE_KEYS = RECIPE_KEYS;

/** The lanes (MESITA-5176: Nearby Organic, Nearby Premier, Popular Organic,
 *  Popular Premier, then Pay). Mirrors RECIPE_ROWS in
 *  _shared/discovery/discovery-recipes.ts. */
export const RECIPE_ROWS = ["places", "placesPremier", "nearby", "nearbyPremier", "popular", "popularPremier", "map", "mapPremier", "pay", "credits"] as const;
export type RecipeRow = (typeof RECIPE_ROWS)[number];
export type Recipes = Record<RecipeRow, Recipe>;

/** `params.mix`: per-mode Temperature, the ad cadence and Premier's rank multiplier (no ad floor since MESITA-5029; Premier's factor is the operator's since MESITA-6694). */
export type MixParams = {
  temperature: Record<RankMode, number>;
  adEvery: number;
  /** Growth's share of Popularity after 30 days of review history. 0.50 at launch. */
  growthWeightCap: number;
  /** Premier's rank multiplier (MESITA-6694): the factor a Premier place
   *  scores in the Inorganic lanes, before the lane's Premier exponent. */
  premierMultiplier: number;
};

/** An organic lane locks Premier exponent at 0. Premier, Pay and Prepay
 *  are not organic. */
export const isOrganicRow = (row: RecipeRow) => row === "places" || row === "nearby" || row === "popular" || row === "map";
/** The three inorganic feed lanes (MESITA-5176; the Map's since
 *  MESITA-5202). Their keys still say Premier; the admin calls them Inorganic. */
export const isPremierRow = (row: string) =>
  row === "placesPremier" || row === "nearbyPremier" || row === "popularPremier" || row === "mapPremier";
/** Home and Map keep the Payments exponent at 0. The two payment lanes edit it. */
export const offersOpen = (row: RecipeRow) => row === "pay" || row === "credits";

/** MESITA-6911: the two payment lanes, Buy Credits Inorganic (`credits`) and
 *  Pay Bill Inorganic (`pay`). Their lists rank by Premier × Payments ×
 *  Proximity (`paymentLaneScore`, _shared/discovery/pipeline-signals-score.ts) after
 *  the places the guest holds credit at, so they read exactly
 *  PAYMENT_ROW_FIELDS; every other number on their rows is the recipe table's
 *  whatever is stored, and the Lanes box shows a dash for it. Mirrors
 *  `isPaymentRow` in _shared/discovery/discovery-recipes.ts. */
export const isPaymentRow = (row: RecipeRow) => row === "pay" || row === "credits";
export const PAYMENT_ROW_FIELDS = ["halfKm", "distanceExp", "premierExp", "offersExp", "batch"] as const;

/**
 * The stored signal numbers (MESITA-3083): Proximity's half distance (km)
 * and exponent (the Catalog pipeline and Chat, MESITA-2909) and
 * Popularity's root (the Map, the Catalog and Chat). Mirrors SignalParams
 * in _shared/discovery/discovery-recipes.ts. `halfReviews` retired with MESITA-3083.
 */
export type SignalParams = {
  /** Proximity is 1 ÷ (1 + (d ÷ D)^e): ½ at D km whatever e is
   *  (MESITA-3015); e = 1 is the plain reciprocal (MESITA-3083). */
  proximity: { halfKm: number; exponent: number };
  /** Popularity is (1 + reviews × stars)^root; 0.33 is the cube root.
   *  `starsPower`: × (stars ÷ 5)^k on the Catalog and Chat (MESITA-4153). */
  popularity: { root: number; starsPower: number };
  /** Home's shuffle after the sort; 0 = none (MESITA-4153). UNREAD since
   *  MESITA-4454 (`mix.temperature` per mode replaces it); MESITA-6531
   *  stripped it from the stored row, and a save writes it back at its
   *  default. `proximity` and `popularity.starsPower` likewise. `popularity.root` is still read: the guest search bar's
   *  Minimum Google compares each Google place at that exponent. The Search
   *  bars card edits it (MESITA-6210). */
  shuffle: { temperature: number };
  /** The eight recipe rows (MESITA-4454): the Ranking card. */
  recipes: Recipes;
  /** Home's mix (MESITA-4454): the Mixing card. */
  mix: MixParams;
};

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
  /** Word by Admin: Single Place › Find's caps (MESITA-2322). */
  admin: NameAdminConfig;
  /** Minimum Popularity (MESITA-2714; Name-only since MESITA-3086): the
   *  guest bar sorts Google places under it last, read at the Catalog root.
   *  0..20, one decimal, default 2.7; 0 = off. */
  popularityFloor: number;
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
/** The Social box's field labels, and the names its refusals use. */
export const SOCIAL_LIKES_LABELS: Record<SocialLikesKey, string> = {
  halfLifeHours: "Half-life (hours)",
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
  feedHalfLifeHours: "Recency half-life (h)",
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

/** Mirrors DeepConfig in _shared/discovery/discovery-config.ts (MESITA-2327). */
export type DeepConfig = { limit: number; minSimilarity: number };
export const DEEP_LIMIT_MIN = 1;
export const DEEP_LIMIT_MAX = 20;
export const DEFAULT_DEEP: DeepConfig = { limit: 5, minSimilarity: 0 };

/** Mirrors the Proximity bounds in _shared/discovery/pipeline-signals.ts (MESITA-3015, MESITA-3083). */
export const HALF_KM_MIN = 0.1;
export const HALF_KM_MAX = 100;
export const EXPONENT_MIN = 0;
/** The server's PROXIMITY_EXPONENT_MAX: 10 since MESITA-5331; 5 before. */
export const EXPONENT_MAX = 10;
/** Mirrors the Popularity root bounds in _shared/discovery/pipeline-signals.ts (MESITA-3083). */
export const POPULARITY_ROOT_MIN = 0.1;
export const POPULARITY_ROOT_MAX = 1;
/** Mirrors STARS_POWER_* and SHUFFLE_TEMPERATURE_* in
 *  _shared/discovery/pipeline-signals.ts (MESITA-4153). */
export const STARS_POWER_MIN = 0;
export const STARS_POWER_MAX = 12;
export const SHUFFLE_TEMPERATURE_MIN = 0;
export const SHUFFLE_TEMPERATURE_MAX = 5;
/** Mirrors the recipe and mix bounds in _shared/discovery/pipeline-signals-score.ts
 *  (MESITA-4454). Half distance and Distance exponent are HALF_KM_* and
 *  EXPONENT_*. */
export const GOOGLE_EXP_MIN = 0;
export const GOOGLE_EXP_MAX = 1;
/** Mirrors STARS_EXP_* in _shared/discovery/pipeline-signals-score.ts: the Google
 *  Stars exponent, the power of stars inside Google (MESITA-6911). */
export const STARS_EXP_MIN = 0;
export const STARS_EXP_MAX = 5;
export const PREMIER_EXP_MIN = 0;
export const PREMIER_EXP_MAX = 2;
export const OFFERS_EXP_MIN = 0;
export const OFFERS_EXP_MAX = 10;
/** Timing's periods (MESITA-5421), designed with Pato: hours in each period
 *  after this hour, p1 to p4 (the fourth powers 1 to 4); p0 is this hour, read as
 *  open or closed. ADMIN TWIN of local-time.ts TIMING_PERIOD_HOURS and
 *  public.discovery_timing_periods(); timing-weights.test.ts pins them
 *  equal. Shown, not edited. */
export const TIMING_PERIOD_HOURS: readonly number[] = [1, 16, 81, 256];
export const TIMING_EXP_MIN = 0;
export const TIMING_EXP_MAX = 10;
export const FOURSQUARE_EXPONENT_MIN = 0;
export const FOURSQUARE_EXPONENT_MAX = 40;
export const LANE_BATCH_MIN = 1;
export const LANE_BATCH_MAX = 50;
export const MIX_TEMPERATURE_MIN = 0;
export const MIX_TEMPERATURE_MAX = 5;
export const AD_EVERY_MIN = 0;
export const AD_EVERY_MAX = 10;
export const GROWTH_WEIGHT_CAP_MIN = 0;
export const GROWTH_WEIGHT_CAP_MAX = 0.8;
/** Mirrors PREMIER_MULTIPLIER_* in _shared/discovery/pipeline-signals-score.ts (MESITA-6694). */
export const PREMIER_MULTIPLIER_MIN = 1;
export const PREMIER_MULTIPLIER_MAX = 10;

/** Mirrors RECIPE_BOUNDS and MIX_BOUNDS in _shared/discovery/discovery-recipes.ts. */
export const RECIPE_BOUNDS = {
  halfKm: { min: HALF_KM_MIN, max: HALF_KM_MAX, decimals: 2 },
  distanceExp: { min: EXPONENT_MIN, max: EXPONENT_MAX, decimals: 1 },
  googleExp: { min: GOOGLE_EXP_MIN, max: GOOGLE_EXP_MAX, decimals: 2 },
  starsExp: { min: STARS_EXP_MIN, max: STARS_EXP_MAX, decimals: 1 },
  foursquareExponent: { min: FOURSQUARE_EXPONENT_MIN, max: FOURSQUARE_EXPONENT_MAX, decimals: 2 },
  premierExp: { min: PREMIER_EXP_MIN, max: PREMIER_EXP_MAX, decimals: 1 },
  offersExp: { min: OFFERS_EXP_MIN, max: OFFERS_EXP_MAX, decimals: 1 },
  timingExp: { min: TIMING_EXP_MIN, max: TIMING_EXP_MAX, decimals: 2 },
  batch: { min: LANE_BATCH_MIN, max: LANE_BATCH_MAX, decimals: 0 },
} as const;

export const MIX_BOUNDS = {
  temperature: { min: MIX_TEMPERATURE_MIN, max: MIX_TEMPERATURE_MAX, decimals: 2 },
  adEvery: { min: AD_EVERY_MIN, max: AD_EVERY_MAX, decimals: 0 },
  growthWeightCap: { min: GROWTH_WEIGHT_CAP_MIN, max: GROWTH_WEIGHT_CAP_MAX, decimals: 2 },
  premierMultiplier: { min: PREMIER_MULTIPLIER_MIN, max: PREMIER_MULTIPLIER_MAX, decimals: 2 },
} as const;

/** The recipe table (Pato, 2026-11-29). Mirrors DEFAULT_RECIPES. */
export const DEFAULT_RECIPES: Recipes = {
  // Home's one list (MESITA-6958, Pato 2026-12-14): half at 3 km on a gentle
  // slope, so a clearly better place a short drive away can still lead.
  places: { halfKm: 3, distanceExp: 2, googleExp: 0.33, starsExp: 2, foursquareExponent: 20, premierExp: 0, offersExp: 0, timingExp: 2, batch: 10 },
  placesPremier: { halfKm: 3, distanceExp: 2, googleExp: 0.2, starsExp: 2, foursquareExponent: 10, premierExp: 2, offersExp: 0, timingExp: 2, batch: 10 },
  // The table's older rows. The values live in Admin differ and are kept in
  // docs/discovery/lanes-and-feeds.md ("The split-bar values").
  nearby: { halfKm: 0.5, distanceExp: 4, googleExp: 0.33, starsExp: 2, foursquareExponent: 20, premierExp: 0, offersExp: 0, timingExp: 4, batch: 10 },
  nearbyPremier: { halfKm: 5, distanceExp: 4, googleExp: 0.17, starsExp: 2, foursquareExponent: 0.5, premierExp: 2, offersExp: 0, timingExp: 4, batch: 10 },
  popular: { halfKm: 5, distanceExp: 2, googleExp: 0.33, starsExp: 2, foursquareExponent: 20, premierExp: 0, offersExp: 0, timingExp: 0.5, batch: 10 },
  popularPremier: { halfKm: 5, distanceExp: 4, googleExp: 0.17, starsExp: 2, foursquareExponent: 0.5, premierExp: 2, offersExp: 0, timingExp: 0.5, batch: 10 },
  map: { halfKm: 5, distanceExp: 2, googleExp: 0.33, starsExp: 2, foursquareExponent: 20, premierExp: 0, offersExp: 0, timingExp: 0.5, batch: 10 },
  mapPremier: { halfKm: 5, distanceExp: 4, googleExp: 0.17, starsExp: 2, foursquareExponent: 0.5, premierExp: 2, offersExp: 0, timingExp: 0.5, batch: 10 },
  pay: { halfKm: 0.5, distanceExp: 5, googleExp: 0.33, starsExp: 2, foursquareExponent: 20, premierExp: 0, offersExp: 10, timingExp: 0, batch: 20 },
  credits: { halfKm: 0.5, distanceExp: 5, googleExp: 0.33, starsExp: 2, foursquareExponent: 20, premierExp: 0, offersExp: 10, timingExp: 0, batch: 20 },
};

/** Mirrors DEFAULT_MIX. */
export const DEFAULT_MIX: MixParams = {
  temperature: { nearby: 0.5, popular: 0.5 },
  adEvery: 1,
  growthWeightCap: 0.5,
  premierMultiplier: 2,
};

/** Mirrors MAP_PLACES_SHOWN_* in _shared/discovery/discovery-map-config.ts (MESITA-2713, MESITA-2909). */
export const MAP_PLACES_SHOWN_MIN = 1;
export const MAP_PLACES_SHOWN_MAX = 200;
const MAP_PLACES_SHOWN_DEFAULT = 50;
/** Mirrors MAP_DOTS_SHOWN_* in _shared/discovery/discovery-map-config.ts (MESITA-3980). */
export const MAP_DOTS_SHOWN_MIN = 0;
export const MAP_DOTS_SHOWN_MAX = 1000;
const MAP_DOTS_SHOWN_DEFAULT = 200;
/** Mirrors CATALOG_PAGE_SIZE_* in _shared/discovery/discovery-map-config.ts (MESITA-2909). */
export const CATALOG_PAGE_SIZE_MIN = 5;
export const CATALOG_PAGE_SIZE_MAX = 100;
const CATALOG_PAGE_SIZE_DEFAULT = 20;
/** Mirrors NAME_POPULARITY_FLOOR_* in _shared/discovery/discovery-name-config.ts (MESITA-2714;
 *  root units since MESITA-3083; on Name since MESITA-3086). */
export const NAME_POPULARITY_FLOOR_MIN = 0;
export const NAME_POPULARITY_FLOOR_MAX = 20;
const NAME_POPULARITY_FLOOR_DEFAULT = 2.7;
/** Mirrors MAP_RELOAD_IDLE_SEC_* in _shared/discovery/discovery-map-config.ts. */
export const MAP_RELOAD_IDLE_SEC_MIN = 0.5;
export const MAP_RELOAD_IDLE_SEC_MAX = 10;
const MAP_RELOAD_IDLE_SEC_DEFAULT = 1.5;
/** Mirrors MAP_RELOAD_MIN_VIEWPORT_PCT_* in _shared/discovery/discovery-map-config.ts (MESITA-2732). */
export const MAP_RELOAD_MIN_VIEWPORT_PCT_MIN = 0;
export const MAP_RELOAD_MIN_VIEWPORT_PCT_MAX = 50;
const MAP_RELOAD_MIN_VIEWPORT_PCT_DEFAULT = 15;

export type MapConfig = {
  minRating: number;
  minReviews: number;
  minPopularity: number;
  /** The Map reloads when it rests, at most once every this many seconds
   *  (MESITA-2444). */
  reloadIdleSec: number;
  /** Min share of the last-reload screen a guest move must cover before
   *  rest-reload (MESITA-2732). 0 = any move. */
  reloadMinViewportPct: number;
  // The source switches `mesitaPopular` / `mesitaClosest` retired (MESITA-2909).
  // `radiusKm` retired (MESITA-3086): the Map's radius is the screen's.
  /** The Map's Popularity root (MESITA-3086): on the Map it only sets how
   *  much a Premier plan outweighs reviews. 0.1..1, two decimals, default 0.33. */
  popularityRoot: number;
  // `proximityWeight` / `popularityWeight` retired (MESITA-2722).
  /** The Map's most pins, 1..200, default 50 (MESITA-2713, MESITA-2909). */
  placesShown: number;
  /** The Map's marks in all, 0..1000, default 200 (MESITA-3980): the top
   *  `placesShown` are pins with cards, the rest up to this many small dots. */
  dotsShown: number;
  /** Home's Catalog page size, 5..100, default 20 (MESITA-2909; it
   *  replaced `catalogPlacesShown`). */
  catalogPageSize: number;
  // `popularityFloor` moved to `name.popularityFloor` (MESITA-3086).
  // `selectedFactor` (the Selected boost) retired with Selected (MESITA-2925):
  // Premier's factor is the paid tier, no knob; the next Save drops it.
};

/** Google stars top out at 5: the ceiling of `map.minRating`. */
export const MIN_RATING_MAX = 5;
const MAP_MIN_POPULARITY_MAX = 1;
/** Name lane caps. */
export const NAME_LANE_COUNT_MAX = 20;
const NAME_FAST_COUNT_DEFAULT = 5;
const NAME_GOOGLE_COUNT_DEFAULT = 3;

/** Mirrors CHAT_PROMPT_MAX in _shared/discovery/discovery-config.ts. */
export const CHAT_PROMPT_MAX = 12_000;

export const DEFAULT_MAP: MapConfig = {
  minRating: 0,
  minReviews: 0,
  minPopularity: 0,
  reloadIdleSec: MAP_RELOAD_IDLE_SEC_DEFAULT,
  reloadMinViewportPct: MAP_RELOAD_MIN_VIEWPORT_PCT_DEFAULT,
  popularityRoot: 0.33,
  placesShown: MAP_PLACES_SHOWN_DEFAULT,
  dotsShown: MAP_DOTS_SHOWN_DEFAULT,
  catalogPageSize: CATALOG_PAGE_SIZE_DEFAULT,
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
  popularityFloor: NAME_POPULARITY_FLOOR_DEFAULT,
};

export const DEFAULT_GENERAL: GeneralConfig = {
  requireActive: true,
  // Off unless the Score overlay switch is on (MESITA-6748).
  showScores: false,
};

/** Mirrors DEFAULT_SIGNAL_PARAMS. */
const DEFAULT_SIGNAL_PARAMS: SignalParams = {
  proximity: { halfKm: 1, exponent: 1 },
  popularity: { root: 0.33, starsPower: 6 },
  shuffle: { temperature: 0.3 },
  recipes: DEFAULT_RECIPES,
  mix: DEFAULT_MIX,
};

export const DEFAULT_CONFIG: DiscoveryConfig = {
  params: DEFAULT_SIGNAL_PARAMS,
  general: DEFAULT_GENERAL,
  map: DEFAULT_MAP,
  name: DEFAULT_NAME,
  deep: DEFAULT_DEEP,
  chat: { prompt: "" },
  social: DEFAULT_SOCIAL,
};

/** Round to the field's own decimals so a float cannot leave the page dirty. */
function bounded(raw: unknown, fallback: number, min: number, max: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(num(raw, fallback, min, max) * factor) / factor;
}

/** One recipe or mix value. Mirrors `reportedParam`: absent, null, blank or
 *  not a number → the fallback; out of bounds → clamped; rounded to the
 *  field's decimals either way. */
function bounds(raw: unknown, fallback: number, b: { min: number; max: number; decimals: number }): number {
  const factor = 10 ** b.decimals;
  const n = typeof raw === "number" ? raw : raw === undefined || raw === null || raw === "" ? Number.NaN : Number(raw);
  const v = Number.isFinite(n) ? Math.min(b.max, Math.max(b.min, n)) : fallback;
  return Math.round(v * factor) / factor;
}

/** The stored row a missing lane reads before its migration or the next
 *  save writes it: a pre-MESITA-5176 `premier` row for the Premier lanes,
 *  and the live Popular pair for the Map's two lanes (MESITA-5202), so the
 *  Map never reorders on deploy. */
function fallbackRow(r: Record<string, unknown>, row: RecipeRow): unknown {
  if (row === "map") return r.popular;
  if (row === "mapPremier") return r.popularPremier ?? r.premier;
  // Buy Credits split from Pay Bill (MESITA-5312): it reads Pay's row
  // until its migration or the next save writes its own.
  if (row === "credits") return r.pay;
  // Home's Places pair (MESITA-6958) has no older row: it reads the table.
  if (row === "places" || row === "placesPremier") return undefined;
  return isPremierRow(row) ? r.premier : undefined;
}

/** The recipe rows. Mirrors `normalizeRecipes`: a missing row or field
 *  reads the table; a retired row is dropped; every organic row's Premier
 *  exponent is 0 whatever is stored (C1, L-1). */
export function coerceRecipes(raw: unknown): Recipes {
  const r = asRecord(raw);
  const out = {} as Recipes;
  for (const row of RECIPE_ROWS) {
    const v = asRecord(r[row] ?? fallbackRow(r, row));
    const d = DEFAULT_RECIPES[row];
    // Buy Credits and Pay Bill keep PAYMENT_ROW_FIELDS (MESITA-6911): the rest is the table's.
    if (isPaymentRow(row)) {
      out[row] = {
        ...d,
        halfKm: bounds(v.halfKm, d.halfKm, RECIPE_BOUNDS.halfKm),
        distanceExp: bounds(v.distanceExp, d.distanceExp, RECIPE_BOUNDS.distanceExp),
        premierExp: bounds(v.premierExp, d.premierExp, RECIPE_BOUNDS.premierExp),
        offersExp: bounds(v.offersExp, d.offersExp, RECIPE_BOUNDS.offersExp),
        batch: bounds(v.batch, d.batch, RECIPE_BOUNDS.batch),
      };
      continue;
    }
    out[row] = {
      halfKm: bounds(v.halfKm, d.halfKm, RECIPE_BOUNDS.halfKm),
      distanceExp: bounds(v.distanceExp, d.distanceExp, RECIPE_BOUNDS.distanceExp),
      googleExp: bounds(v.googleExp, d.googleExp, RECIPE_BOUNDS.googleExp),
      starsExp: bounds(v.starsExp, d.starsExp, RECIPE_BOUNDS.starsExp),
      foursquareExponent: bounds(v.foursquareExponent, d.foursquareExponent, RECIPE_BOUNDS.foursquareExponent),
      premierExp: isOrganicRow(row) ? 0 : bounds(v.premierExp, d.premierExp, RECIPE_BOUNDS.premierExp),
      offersExp: offersOpen(row) ? bounds(v.offersExp, d.offersExp, RECIPE_BOUNDS.offersExp) : 0,
      timingExp: bounds(v.timingExp, d.timingExp, RECIPE_BOUNDS.timingExp),
      batch: bounds(v.batch, d.batch, RECIPE_BOUNDS.batch),
    };
  }
  return out;
}

/** `params.mix`. Mirrors `normalizeMix`. */
export function coerceMix(raw: unknown): MixParams {
  const r = asRecord(raw);
  const t = asRecord(r.temperature);
  const temp = (mode: RankMode) => bounds(t[mode], DEFAULT_MIX.temperature[mode], MIX_BOUNDS.temperature);
  return {
    // A stored `temperature.family` is not read; this save drops it (MESITA-5181).
    temperature: { nearby: temp("nearby"), popular: temp("popular") },
    adEvery: bounds(r.adEvery, DEFAULT_MIX.adEvery, MIX_BOUNDS.adEvery),
    growthWeightCap: bounds(r.growthWeightCap, DEFAULT_MIX.growthWeightCap, MIX_BOUNDS.growthWeightCap),
    premierMultiplier: bounds(r.premierMultiplier, DEFAULT_MIX.premierMultiplier, MIX_BOUNDS.premierMultiplier),
  };
}

/**
 * The signal numbers. Mirrors `normalizeSignalParams`: rebuilt
 * field by field, so the retired deck's bags (maxKm, timing, category,
 * priorRating, …), the retired calibration (halfDistanceKm,
 * referenceRating/Reviews, MESITA-2347), the linear `balance`
 * (MESITA-2428), the weights table `modes` (MESITA-2687), `proximity.reachKm`
 * and `selected` (MESITA-2703) are dropped on the next Save;
 * `proximity.halfKm` (the Catalog's half distance, MESITA-2909) and
 * `proximity.exponent` (MESITA-3083) are the proximity fields;
 * `radiusDivisor` (MESITA-2720) and `catalogRadiusDivisor` drop.
 * `popularity.root` is the one popularity field (MESITA-3083); the unread
 * `halfReviews` drops with it. A missing key reads its default.
 */
function coerceParams(raw: unknown): SignalParams {
  const r = (raw ?? {}) as Record<string, unknown>;
  const prox = (r.proximity ?? {}) as Record<string, unknown>;
  const pop = (r.popularity ?? {}) as Record<string, unknown>;
  const shuffle = (r.shuffle ?? {}) as Record<string, unknown>;
  const d = DEFAULT_SIGNAL_PARAMS;
  return {
    proximity: {
      halfKm: bounded(prox.halfKm, d.proximity.halfKm, HALF_KM_MIN, HALF_KM_MAX, 1),
      exponent: bounded(prox.exponent, d.proximity.exponent, EXPONENT_MIN, EXPONENT_MAX, 1),
    },
    popularity: {
      root: bounded(pop.root, d.popularity.root, POPULARITY_ROOT_MIN, POPULARITY_ROOT_MAX, 2),
      starsPower: bounded(pop.starsPower, d.popularity.starsPower, STARS_POWER_MIN, STARS_POWER_MAX, 1),
    },
    shuffle: {
      temperature: bounded(
        shuffle.temperature,
        d.shuffle.temperature,
        SHUFFLE_TEMPERATURE_MIN,
        SHUFFLE_TEMPERATURE_MAX,
        2,
      ),
    },
    recipes: coerceRecipes(r.recipes),
    mix: coerceMix(r.mix),
  };
}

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
    params: { ...asRecord(r.params), ...coerceParams(r.params) },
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
  const likes = (k: SocialLikesKey) => bounds(s[k], DEFAULT_SOCIAL[k], { ...SOCIAL_LIKES_BOUNDS[k], decimals: 0 });
  return {
    latestEvents: bounds(s.latestEvents, DEFAULT_SOCIAL.latestEvents, {
      min: SOCIAL_LATEST_EVENTS_MIN,
      max: SOCIAL_LATEST_EVENTS_MAX,
      decimals: 0,
    }),
    halfLifeHours: likes("halfLifeHours"),
    followerCap: likes("followerCap"),
    unknownFollowers: likes("unknownFollowers"),
    feedHalfKm: bounds(s.feedHalfKm, DEFAULT_SOCIAL.feedHalfKm, SOCIAL_FEED_BOUNDS.feedHalfKm),
    feedDistanceExp: bounds(s.feedDistanceExp, DEFAULT_SOCIAL.feedDistanceExp, SOCIAL_FEED_BOUNDS.feedDistanceExp),
    feedHalfLifeHours: bounds(s.feedHalfLifeHours, DEFAULT_SOCIAL.feedHalfLifeHours, SOCIAL_FEED_BOUNDS.feedHalfLifeHours),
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
    popularityFloor:
      Math.round(
        num(n.popularityFloor, DEFAULT_NAME.popularityFloor, NAME_POPULARITY_FLOOR_MIN, NAME_POPULARITY_FLOOR_MAX) * 10,
      ) / 10,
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
    minRating: Math.round(
      num(m.minRating, DEFAULT_MAP.minRating, 0, MIN_RATING_MAX) * 10,
    ) / 10,
    minReviews: Math.round(num(m.minReviews, DEFAULT_MAP.minReviews, 0, 100_000)),
    minPopularity: Math.round(
      num(m.minPopularity, DEFAULT_MAP.minPopularity, 0, MAP_MIN_POPULARITY_MAX) * 100,
    ) / 100,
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
    // source switches, `catalogPlacesShown`, and since MESITA-3086 `radiusKm`
    // and `popularityFloor`) is dropped on the next save.
    popularityRoot:
      Math.round(
        num(m.popularityRoot, DEFAULT_MAP.popularityRoot, POPULARITY_ROOT_MIN, POPULARITY_ROOT_MAX) * 100,
      ) / 100,
    placesShown: Math.round(
      num(m.placesShown, DEFAULT_MAP.placesShown, MAP_PLACES_SHOWN_MIN, MAP_PLACES_SHOWN_MAX),
    ),
    dotsShown: Math.round(
      num(m.dotsShown, DEFAULT_MAP.dotsShown, MAP_DOTS_SHOWN_MIN, MAP_DOTS_SHOWN_MAX),
    ),
    catalogPageSize: Math.round(
      num(m.catalogPageSize, DEFAULT_MAP.catalogPageSize, CATALOG_PAGE_SIZE_MIN, CATALOG_PAGE_SIZE_MAX),
    ),
  };
}

// ── What each card saves (MESITA-4454) ─────────────────────────────────────

/** A card's share of the blob. Each Discovery card names its own in
 *  PipelineBoxes.tsx's BOX_SLICES; no two cards share one. */
export type DiscoverySlice =
  // The Score overlay card (MESITA-4757): `general.showScores` alone, never
  // `requireActive`.
  | "scoreOverlay"
  // The Map display card (MESITA-4454): the reload timing of `map`, never
  // the Catalog's page size or the floors. The pin counts moved to
  // `mapSize` (MESITA-5267).
  | "mapDisplay"
  // The Map's pins and marks: `map.placesShown` and `map.dotsShown`, nothing
  // else. Lanes' Size column under MESITA-5267; Feeds' Map section since MESITA-5276.
  | "mapSize"
  | "nameDeep"
  // The Lanes card (MESITA-5151, was Ranking): every recipe row's keys
  // (`LANE_KEYS`, `batch` included since MESITA-5262), laid over the live rows.
  | "lanes"
  // The Feeds card (MESITA-5151, was Mixing): `params.mix` only (the batches
  // moved to Lanes, MESITA-5262). `map.catalogPageSize` stays unwritten (MESITA-4517).
  | "feeds"
  // The Social card (MESITA-4572): `social`, sent whole: the feed's length
  // and the three likes ranking parameters (MESITA-5693).
  | "social"
  // Configurations › Memo's two cards (MESITA-7173): `chat` and `deep`.
  | "memoVoice"
  | "memoSearch"
  // Name's Locations switch (MESITA-2319).
  | "nameLocations"
  // Name's idle seconds and Name by Admin's caps (MESITA-2322).
  | "nameIdle"
  | "nameAdmin"
  // Name's Minimum Popularity (MESITA-3086): only the Search bars card writes it.
  | "nameFloor"
  // `params.popularity.root` (MESITA-6210): only the Search bars card writes it.
  | "popularityRoot";

/** The `map` keys the Map display card owns (MESITA-4454): reload timing
 *  since MESITA-5267. */
const MAP_DISPLAY_KEYS = ["reloadIdleSec", "reloadMinViewportPct"] as const;
/** The `map` keys Feeds' Map section owns (MESITA-5276; Lanes' Size under MESITA-5267). */
const MAP_SIZE_KEYS = ["placesShown", "dotsShown"] as const;

function pick<T extends object, K extends keyof T>(o: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) out[k] = o[k];
  return out;
}

/** `keys` of every row in `sent`, laid over `live` row by row, over the
 *  union of both row sets so no row is dropped (MESITA-5151). */
function layRecipes(live: Recipes, sent: Recipes, keys: readonly (keyof Recipe)[]): Recipes {
  const out = { ...live } as Recipes;
  const rows = new Set<RecipeRow>([...(Object.keys(live) as RecipeRow[]), ...(Object.keys(sent) as RecipeRow[])]);
  for (const row of rows) {
    const from = sent[row];
    const base = live[row] ?? from;
    if (!base) continue;
    const next = { ...base };
    if (from) for (const k of keys) (next as Record<string, unknown>)[k] = from[k];
    out[row] = next;
  }
  return out;
}

/** `live` with the `slices` of `edited` laid over it, and nothing else of
 *  `edited`. A save lays a card's edits over a fresh read this way, and a card
 *  lays its own edits over another card's saved answer the same way
 *  (MESITA-6015), so the numbers it shows from other cards are never stale. */
export function laySlices(
  live: DiscoveryConfig,
  edited: DiscoveryConfig,
  slices: readonly DiscoverySlice[],
): DiscoveryConfig {
  const keys = new Set(slices);
  return {
    ...live,
    general: {
      ...live.general,
      ...(keys.has("scoreOverlay") ? { showScores: edited.general.showScores } : null),
    },
    map: {
      ...live.map,
      ...(keys.has("mapDisplay") ? pick(edited.map, MAP_DISPLAY_KEYS) : null),
      ...(keys.has("mapSize") ? pick(edited.map, MAP_SIZE_KEYS) : null),
    },
    name: {
      ...live.name,
      deep: keys.has("nameDeep") ? edited.name.deep : live.name.deep,
      locations: keys.has("nameLocations") ? edited.name.locations : live.name.locations,
      idleSec: keys.has("nameIdle") ? edited.name.idleSec : live.name.idleSec,
      admin: keys.has("nameAdmin") ? edited.name.admin : live.name.admin,
      popularityFloor: keys.has("nameFloor") ? edited.name.popularityFloor : live.name.popularityFloor,
    },
    params: {
      ...live.params,
      popularity: keys.has("popularityRoot")
        ? { ...live.params.popularity, root: edited.params.popularity.root }
        : live.params.popularity,
      recipes: keys.has("lanes")
        ? layRecipes(live.params.recipes, edited.params.recipes, LANE_KEYS)
        : live.params.recipes,
      ...(keys.has("feeds") ? { mix: edited.params.mix } : null),
    },
    chat: keys.has("memoVoice") ? edited.chat : live.chat,
    deep: keys.has("memoSearch") ? edited.deep : live.deep,
    social: keys.has("social") ? edited.social : live.social,
  };
}

/** True when the `slices` read the same in `loaded` and `fresh`: what a card
 *  loaded still stands, so a 409 caused by another card's or another
 *  section's save is safe to resend on the fresh stamp (MESITA-6015). */
export function sameSlices(
  loaded: DiscoveryConfig,
  fresh: DiscoveryConfig,
  slices: readonly DiscoverySlice[],
): boolean {
  return JSON.stringify(laySlices(fresh, loaded, slices)) === JSON.stringify(fresh);
}

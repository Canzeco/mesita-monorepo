// The recipe table — `params.recipes`, `params.mix` and the signal numbers of
// `params` (DISCOVERY RANKING v2, MESITA-4454): the lane rows, their
// defaults and bounds, and the reads a ranking makes of them (`recipeFor`,
// `recipeRow`, `laneBatch`, `mixFor`). Split from discovery-config.ts
// (MESITA-7032); the normalizers are discovery-recipes-normalize.ts.

import {
  POPULARITY_ROOT_DEFAULT,
  POPULARITY_ROOT_MAX,
  POPULARITY_ROOT_MIN,
  PROXIMITY_EXPONENT_DEFAULT,
  PROXIMITY_EXPONENT_MAX,
  PROXIMITY_EXPONENT_MIN,
  PROXIMITY_HALF_KM_DEFAULT,
  PROXIMITY_HALF_KM_MAX,
  PROXIMITY_HALF_KM_MIN,
  SHUFFLE_TEMPERATURE_DEFAULT,
  SHUFFLE_TEMPERATURE_MAX,
  SHUFFLE_TEMPERATURE_MIN,
  STARS_POWER_DEFAULT,
  STARS_POWER_MAX,
  STARS_POWER_MIN,
} from "./pipeline-signals.ts";
import {
  AD_EVERY_MAX,
  AD_EVERY_MIN,
  FOURSQUARE_EXPONENT_MAX,
  FOURSQUARE_EXPONENT_MIN,
  GOOGLE_EXP_MAX,
  GOOGLE_EXP_MIN,
  STARS_EXP_MAX,
  STARS_EXP_MIN,
  GROWTH_WEIGHT_CAP_MAX,
  PREMIER_MULTIPLIER_DEFAULT,
  PREMIER_MULTIPLIER_MAX,
  PREMIER_MULTIPLIER_MIN,
  GROWTH_WEIGHT_CAP_MIN,
  MIX_TEMPERATURE_MAX,
  MIX_TEMPERATURE_MIN,
  OFFERS_EXP_MAX,
  OFFERS_EXP_MIN,
  TIMING_EXP_MAX,
  TIMING_EXP_MIN,
  PREMIER_EXP_MAX,
  PREMIER_EXP_MIN,
  type Recipe,
} from "./pipeline-signals-score.ts";
import { type RankMode } from "./pipeline-signals-weave.ts";
import { FEEDS, homeFeedKey } from "./discovery-feeds.ts";

/**
 * The stored signal numbers (MESITA-3083): Proximity's half distance (km)
 * and exponent, and Popularity's root and stars weight. Since MESITA-4454
 * the recipe rows and the mix are what the Map, the Catalog and Chat read;
 * of the rest only `popularity.root` is read, by the Name floor
 * (discovery-config.ts). The two Area weights
 * (`map.proximityWeight`, `map.popularityWeight`) stay retired
 * (MESITA-2722); Popularity's reviews for half credit (`halfReviews`) was
 * stored and mirrored but read by nothing, so it retired with MESITA-3083.
 */
export type SignalParams = {
  /** `halfKm`: Proximity is ½ at this many km (MESITA-2909); `exponent`:
   *  the curve's shape, 1 = the plain reciprocal (MESITA-3083). UNREAD since
   *  MESITA-4454 (each recipe row has its own `halfKm` and `distanceExp`). */
  proximity: { halfKm: number; exponent: number };
  /** `root`: Popularity is (1 + reviews × stars)^root, 0.33 = the cube
   *  root, read by the Name floor; `starsPower`: × (stars ÷ 5)^k (MESITA-4153),
   *  UNREAD since MESITA-4454. */
  popularity: { root: number; starsPower: number };
  /** `temperature`: Home's shuffle after the sort; 0 = none (MESITA-4153).
   *  UNREAD since MESITA-4454 (`mix.temperature` per mode replaces it). */
  shuffle: { temperature: number };
  /** The recipe rows (MESITA-4454, MESITA-4517, MESITA-4548). */
  recipes: Recipes;
  /** Home's mix (MESITA-4454): per-mode Temperature, ad floor, ad cadence. */
  mix: MixParams;
};

/** Ten lane rows: Home's one list (below), the seven lanes of MESITA-5202 plus `credits` (Buy
 *  Credits; `pay` is Pay Bill), both money rows scored by Premier × Payments ×
 *  Proximity since MESITA-6911 (Pato 2026-11-29: "Nearby Organic, Nearby
 *  Inorganic, Popular Organic, Popular Inorganic, Map Organic, Map
 *  Inorganic, Paypage Inorganic"). `nearby`, `popular` and `map` are the
 *  organic lanes; `nearbyPremier`, `popularPremier` and `mapPremier` the
 *  inorganic ones each feed draws its ad slots from (the keys predate the
 *  word Inorganic: a renamed key resets live config). `map` and
 *  `mapPremier` were copied from the live Popular pair (migration
 *  20261129170000); until then they read it (`fallbackRow`). The
 *  one Premier row of MESITA-5162 seeded both (migration 20261129120000). Pay is one lane: Prepay and Pay Bill are one list since
 *  MESITA-5172 (Pato: "prepay and pay must be same list"); a saved
 *  `prepay` row is dropped by the next save. The twelve rows before
 *  them (`catalogNearbyOrganic` … `mapFamilyInorganic`) are dropped by
 *  migration 20261129080000 and by the next save. */
/** `places` and `placesPremier` (MESITA-6958) are Home's one list; a stored
 *  config from before them reads the recipe table for both. */
export const RECIPE_ROWS = ["places", "placesPremier", "nearby", "nearbyPremier", "popular", "popularPremier", "map", "mapPremier", "pay", "credits"] as const;
export type RecipeRow = (typeof RECIPE_ROWS)[number];
export type Recipes = Record<RecipeRow, Recipe>;

/** `params.mix` (MESITA-4454). `temperature` per mode (every weave's
 *  shuffle, MESITA-5170; 0 = the merged order exactly); `adEvery`: one ad slot after every N organic
 *  places, 0 = no ads (Catalog and Map). `growthWeightCap` is still loaded so
 *  an old save round-trips. Ranking ignores it: recent weight is fixed at
 *  0.20 + 0.60 × min(observedDays / 30, 1), capped at 80%. */
export type MixParams = {
  temperature: Record<RankMode, number>;
  adEvery: number;
  growthWeightCap: number;
  /** Premier's rank multiplier (MESITA-6694): the factor a Premier place
   *  (tier 1) scores, raised to each lane's Premier exponent. The operator
   *  sets it on Admin › Discovery › Feeds. A saved `proFactor` / `maxFactor`
   *  (retired by MESITA-5150) is still dropped; old Max days score
   *  max(3, this). */
  premierMultiplier: number;
};

/** An organic lane locks Premier exponent at 0. Premier and Pay are not
 *  organic. */
export const isOrganicRow = (row: RecipeRow) => row === "places" || row === "nearby" || row === "popular" || row === "map";
/** The four inorganic lanes (MESITA-5176; the Map's since MESITA-5202,
 *  Home's one list's since MESITA-6958). Their keys still say Premier; the
 *  admin calls them Inorganic. */
export const isPremierRow = (row: string) =>
  row === "placesPremier" || row === "nearbyPremier" || row === "popularPremier" || row === "mapPremier";
/** Home and Map keep the Payments exponent at 0. The two payment lanes edit it. */
export const offersOpen = (row: RecipeRow) => row === "pay" || row === "credits";
/** MESITA-6911: the two payment lanes, Buy Credits Inorganic (`credits`) and
 *  Pay Bill Inorganic (`pay`). They rank by Premier × Payments × Proximity
 *  (`paymentLaneScore`), so they read exactly PAYMENT_ROW_FIELDS; every other
 *  number on their rows reads the recipe table whatever is stored. Mirrors
 *  `isPaymentRow` in the admin's catalog.ts. */
export const isPaymentRow = (row: RecipeRow) => row === "pay" || row === "credits";
export const PAYMENT_ROW_FIELDS = ["halfKm", "distanceExp", "premierExp", "offersExp", "batch"] as const;

/** The recipe table (Pato, 2026-11-29). The Foursquare boost is 1 + raw^exponent (MESITA-6210).
 *  Nearby is short (half at 500 m, exponent 4), Popular long (half at 5 km,
 *  exponent 2), Premier long and steep with the plan factor squared
 *  (1 · 4 · 9) and Google and Foursquare softened. The two payment lanes
 *  read only Half distance, Distance exponent, Premier exponent and Payments
 *  exponent (MESITA-6911; Pato's starting values 0.5 · 5 · 2 · 10). */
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

/** A lane's batch when a caller's row has none (MESITA-4517). */
const LANE_BATCH_DEFAULT = 10;
export const LANE_BATCH_MIN = 1;
/** 50: a weave (a lane plus Premier) stays within one 100-id fill. */
export const LANE_BATCH_MAX = 50;

export const DEFAULT_MIX: MixParams = {
  temperature: { nearby: 0.5, popular: 0.5 },
  adEvery: 1,
  growthWeightCap: 0.5,
  premierMultiplier: PREMIER_MULTIPLIER_DEFAULT,
};

/** Legal ranges of a recipe row and of the mix (MESITA-4454). */
export const RECIPE_BOUNDS = {
  halfKm: { min: PROXIMITY_HALF_KM_MIN, max: PROXIMITY_HALF_KM_MAX, decimals: 2 },
  distanceExp: { min: PROXIMITY_EXPONENT_MIN, max: PROXIMITY_EXPONENT_MAX, decimals: 1 },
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

/** The signal numbers. A blob with no `params` reads these. */
export const DEFAULT_SIGNAL_PARAMS: SignalParams = {
  proximity: { halfKm: PROXIMITY_HALF_KM_DEFAULT, exponent: PROXIMITY_EXPONENT_DEFAULT },
  popularity: { root: POPULARITY_ROOT_DEFAULT, starsPower: STARS_POWER_DEFAULT },
  shuffle: { temperature: SHUFFLE_TEMPERATURE_DEFAULT },
  recipes: DEFAULT_RECIPES,
  mix: DEFAULT_MIX,
};

/** Legal ranges for the signal numbers. */
export const SIGNAL_PARAM_BOUNDS = {
  halfKm: {
    min: PROXIMITY_HALF_KM_MIN,
    max: PROXIMITY_HALF_KM_MAX,
    decimals: 1,
  },
  exponent: {
    min: PROXIMITY_EXPONENT_MIN,
    max: PROXIMITY_EXPONENT_MAX,
    decimals: 1,
  },
  root: {
    min: POPULARITY_ROOT_MIN,
    max: POPULARITY_ROOT_MAX,
    decimals: 2,
  },
  starsPower: {
    min: STARS_POWER_MIN,
    max: STARS_POWER_MAX,
    decimals: 1,
  },
  temperature: {
    min: SHUFFLE_TEMPERATURE_MIN,
    max: SHUFFLE_TEMPERATURE_MAX,
    decimals: 2,
  },
} as const;
/** The recipe row a screen, mode and lane read (M-f, MESITA-5162,
 *  MESITA-5176, MESITA-5181, MESITA-5202). The Map reads its own two lanes
 *  (`map`, `mapPremier`). While Home is one list (`HOME_SPLIT` false,
 *  MESITA-6958) every other read is `places` / `placesPremier`. With Home
 *  split, Nearby (Home Nearby, Chat) reads
 *  `nearby` / `nearbyPremier`; Popular and no mode (the place screen's
 *  score) read `popular` / `popularPremier`. The Map's recipes have no Proximity:
 *  distance is its screen circle, never its score. */
export function recipeFor(
  mode: RankMode | "map" | undefined,
  lane: "organic" | "inorganic",
  cfg: { params: Pick<SignalParams, "recipes"> | SignalParams },
): Recipe {
  const inorganic = lane === "inorganic";
  const feed = FEEDS[mode === "map" ? "map" : homeFeedKey(mode === "nearby" ? "nearby" : "popular")];
  const row = (inorganic ? feed.inorganic : feed.organic[0]) as RecipeRow;
  const r = recipeRow(row, cfg);
  return mode === "map" ? withoutDistance(r) : r;
}

/** A recipe with Proximity left out (the Map, MESITA-5162). */
export function withoutDistance(r: Recipe): Recipe {
  return { ...r, halfKm: null, distanceExp: null };
}

/** One named row, or the recipe table's when a cfg predates it. */
export function recipeRow(
  row: RecipeRow,
  cfg: { params: Pick<SignalParams, "recipes"> | SignalParams },
): Recipe {
  return cfg.params?.recipes?.[row] ?? DEFAULT_RECIPES[row];
}

/** A lane's batch: the row's, else 10 (MESITA-4517). */
export function laneBatch(recipe: Recipe): number {
  const b = recipe.batch;
  return typeof b === "number" && Number.isFinite(b) && b >= 1 ? Math.floor(b) : LANE_BATCH_DEFAULT;
}

/** The mix, or its defaults on a cfg that predates it. */
export function mixFor(cfg: { params: Partial<Pick<SignalParams, "mix">> }): MixParams {
  return cfg.params?.mix ?? DEFAULT_MIX;
}

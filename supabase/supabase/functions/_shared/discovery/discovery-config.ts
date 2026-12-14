// Discovery config — the operator's half of the Discovery model (docs/discovery/
// admin-discovery.md, MESITA-2327).
//
// Keys: params · general · map · name · deep · chat · social.
// Admin: one page, seven cards (Score overlay · Lanes · Timing periods ·
// Feeds · Map · Search bars · Social, the console's PipelineBoxes.tsx); each
// card saves only its own slices.
//
//   params     The recipe table (`params.recipes`: eight lane rows, Nearby ·
//              Nearby Premier · Popular · Popular Premier · Map · Map Premier
//              · Pay · Credits) and the mix (`params.mix`); see DISCOVERY
//              RANKING v2 below.
//   general    Discovery-wide. requireActive — the post-Google wipe
//              (discovery-general-gate.ts). No reviews floor: the
//              Popularity floor is the quality cut (MESITA-2721).
//   chat       The Chat Agent's system prompt. Blank → memo_config, then the
//              in-code persona (memo-prompt.ts).
//
// RETIRED WITH THE SWIPE DECK (MESITA-2328): `weights`, `weightsByMode`,
// `engines`, the `swipe` slice and the deck's shape numbers on `params`. The
// normalizer rebuilds the top level key by key, so a retired TOP-LEVEL key
// (`weights`, `weightsByMode`, `engines`, `swipe`) is dropped on the next
// save. `swipe` was a persisted key: it is dropped, never renamed. A retired
// key directly under `params` or `map` is NOT dropped by a save: see UNKNOWN
// KEYS SURVIVE below; only a migration deletes it. Inside a typed object the
// normalizer rebuilds (`params.proximity`, `params.recipes` and each row,
// `params.mix`, `name`, `deep`, `general`, `social`) a retired field is
// dropped on the next save.
//
// RETIRED WITH LIST-PLACES' LISTED LANES (MESITA-2337): `filters`, the
// operator floor of the listed Mesita pool. Its last readers were the
// `{ lat, lng }` lane without `google: true` and the newest-first lane; the
// Area pipeline gates its own read (`mesitaPoolQuery`).
//
// RETIRED AS UNREAD (MESITA-2687): `params.modes` (the weights table: no view
// read it after MESITA-2516, and its stored Nearby row ranked Chat by distance
// alone), `map.supers` (every guest family is on; its keys and the Map's
// Nearby batteries were deleted by MESITA-2974) and
// `map.reloadMinKm` / `reloadMinSec` (the Map's distance gate, MESITA-2451).
//
// RETIRED WITH THE FOUR SOURCES (MESITA-2703): `map.googlePlaces`,
// `map.mapGooglePlaces`, `map.mesitaPlaces` (the 20/40/60 stops),
// `map.googleFill` (the two Google switches are Google's on/off),
// `params.proximity.reachKm` (the radius gates; the Proximity curve stopped
// reading it) and `params.selected` (the Area score is Proximity^a ×
// Popularity^b). Migration 20261023020000 strips them from the stored row.
// `params.proximity` came back with ONE field, `halfKm`, the reciprocal
// curve's distance for half credit (MESITA-2706); it became `radiusDivisor`,
// half credit at radius ÷ k (MESITA-2720), and a stored `halfKm` or
// `reachKm` was dropped on the next save.
//
// RETIRED WITH SELECTED (MESITA-2925): `map.selectedFactor`, the operator's
// Selected boost. Premier's factor is the row's paid tier, no knob. A save
// keeps the key under `map` (UNKNOWN KEYS SURVIVE); only a migration deletes it.
//
// RETIRED WITH THE MAP / CATALOG SPLIT (MESITA-2909): `map.mesitaPopular` and
// `map.mesitaClosest` (the two 20-place source switches), `map.catalogPlacesShown`
// (the Catalog returns the whole ranked list; `map.catalogPageSize` pages it)
// and `params.proximity.radiusDivisor` (the Distance penalty: the Map has no
// Proximity, and the Catalog's is the log curve with `params.proximity.halfKm`,
// the half distance in km). `radiusDivisor` is dropped on the next save
// (`params.proximity` is rebuilt); the three `map` keys survive a save
// (UNKNOWN KEYS SURVIVE) until a migration deletes them.
//
// RETIRED AS ALWAYS ON (MESITA-2767): `name.fast.supers` and
// `name.deep.supers`, the Search bar's family switches. Nothing read them
// (every family rode every call), so an off switch lied to the operator.
// Migration 20261028233000 strips them from the stored row.

//
// DISCOVERY RANKING v2 (MESITA-4454): `params.recipes` (eight lane rows:
// Nearby · Nearby Premier · Popular · Popular Premier · Map · Map Premier ·
// Pay · Credits; a stored config without `credits` reads Pay's row for it) and `params.mix` (per-mode Temperature, ad floor,
// ad cadence) are what the Map, the Catalog and Chat read now. Seeded by
// migration 20261119060000; a missing key reads its default. The keys they
// replace (`params.proximity`, `params.popularity.starsPower`,
// `params.shuffle.temperature`, `map.popularityRoot`) are UNREAD: MESITA-6531
// stripped them from the stored row, and the normalizers still emit them, so
// a save writes them back at their defaults.
// `params.popularity.root` is NOT unread: the Name floor reads it
// (name-pipeline.ts, demoteGoogleUnderFloor), and the Search bars card edits
// it (MESITA-6210); the Map, Home and Chat do not read it.
//
// UNKNOWN KEYS SURVIVE (H-2): under `params` and `map` the normalized object
// is the raw one with the typed keys overlaid, so a key this build does not
// know (a newer build's, or a retired one waiting for its migration) is never
// dropped by a read or a save.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { asRecord, bool, num } from "../core/config-coerce.ts";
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
  TIMING_EXP_DEFAULT,
  TIMING_EXP_MAX,
  TIMING_EXP_MIN,
  PREMIER_EXP_MAX,
  PREMIER_EXP_MIN,
  type RankMode,
  type Recipe,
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
import { errorMessage } from "../core/errors.ts";
import { FEEDS, homeFeedKey } from "./discovery-feeds.ts";

/**
 * The stored signal numbers (MESITA-3083): Proximity's half distance (km)
 * and exponent (the Catalog pipeline and Chat, MESITA-2909), and
 * Popularity's root (the Map, the Catalog and Chat). The two Area weights
 * (`map.proximityWeight`, `map.popularityWeight`) stay retired
 * (MESITA-2722); Popularity's reviews for half credit (`halfReviews`) was
 * stored and mirrored but read by nothing, so it retired with MESITA-3083.
 */
export type SignalParams = {
  /** `halfKm`: Proximity is ½ at this many km (MESITA-2909); `exponent`:
   *  the curve's shape, 1 = the plain reciprocal (MESITA-3083). */
  proximity: { halfKm: number; exponent: number };
  /** `root`: Popularity is (1 + reviews × stars)^root, 0.33 = the cube
   *  root; `starsPower`: × (stars ÷ 5)^k on the Catalog and Chat
   *  (MESITA-4153). */
  popularity: { root: number; starsPower: number };
  /** `temperature`: Home's shuffle after the sort; 0 = none (MESITA-4153).
   *  UNREAD since MESITA-4454 (`mix.temperature` per mode replaces it). */
  shuffle: { temperature: number };
  /** The recipe rows (MESITA-4454, MESITA-4517, MESITA-4548). */
  recipes: Recipes;
  /** Home's mix (MESITA-4454): per-mode Temperature, ad floor, ad cadence. */
  mix: MixParams;
};

/** The eight lane rows: the seven lanes of MESITA-5202 plus `credits` (Buy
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
/** The three inorganic feed lanes (MESITA-5176; the Map's since
 *  MESITA-5202). Their keys still say Premier; the admin calls them Inorganic. */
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
export const LANE_BATCH_DEFAULT = 10;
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

/** Told about every stored value the normalizer could not keep as is: out
 *  of bounds (clamped), not a number, or null where a number is required
 *  (DX-f, L-1). `key` is the dotted path. */
export type OnClamp = (key: string, raw: unknown) => void;

/**
 * The Deep pipeline (MESITA-2327): open-ended discovery over Mesita Places by
 * the Description signal, called by Chat. `limit` caps the places handed to
 * Chat; `minSimilarity` is a floor on the Description score (0 = off).
 */
export type DeepConfig = {
  limit: number;
  minSimilarity: number;
};

export const DEEP_LIMIT_MIN = 1;
export const DEEP_LIMIT_MAX = 20;
export const DEFAULT_DEEP: DeepConfig = { limit: 5, minSimilarity: 0 };

/**
 * The Map and Catalog pipelines' policy (MESITA-2909): the Map ranks every
 * Mesita place inside its screen radius by Popularity × the Premier factor
 * and shows the top `placesShown`; the Catalog ranks the whole catalog by
 * Proximity × Popularity × the factor and pages it by `catalogPageSize`.
 * Mesita's places only (Google Nearby retired in MESITA-2872). Operator
 * numbers since MESITA-1699. Floors still exclude; 0 = off.
 */
export type MapConfig = {
  minRating: number;
  minReviews: number;
  minPopularity: number;
  /**
   * The Map reloads when it comes to rest, at most once every this many
   * seconds counted from the last reload (MESITA-2440, MESITA-2451), sent by
   * consumer-places-list (MESITA-2444). `MAP_RELOAD_IDLE_SEC_MIN`..`MAX`
   * (the client's own clamp), two decimals, default 1.5.
   */
  reloadIdleSec: number;
  /**
   * Share of the screen at last reload the camera must move before an idle
   * reload fires (MESITA-2732). Pan as a fraction of that view, or a zoom
   * that scales it by that much. 0 = any guest move (MESITA-2451).
   * `MAP_RELOAD_MIN_VIEWPORT_PCT_MIN`..`MAX`, one decimal, default 15.
   */
  reloadMinViewportPct: number;
  // `googlePopular` / `googleClosest` (the two Google Nearby sources)
  // retired in MESITA-2872; `mesitaPopular` / `mesitaClosest` (the two
  // Mesita ones) in MESITA-2909: each pipeline reads every Mesita place.
  // `radiusKm` (the current-location radius) retired in MESITA-3086 (Pato:
  // "the radius depends on the screen size"): the no-screen fallback, Chat
  // and the Social feed read `NO_SCREEN_RADIUS_KM`. Dropped on the next Save.
  /**
   * THE MAP'S POPULARITY ROOT (MESITA-3086): the Map ranks by
   * (1 + reviews × stars)^popularityRoot × the Premier factor, so the root
   * only sets how much a Premier plan outweighs reviews there (two plain
   * places keep their order at any root). `POPULARITY_ROOT_MIN`..`MAX`, two
   * decimals, default 0.33. UNREAD since MESITA-4454; the Search bar's
   * root is `params.popularity.root`.
   */
  popularityRoot: number;
  // `proximityWeight` and `popularityWeight` (the exponents a and b,
  // MESITA-2504/2703) retired in MESITA-2722: dropped on the next Save.
  /**
   * THE MAP'S MOST PINS (Pato, MESITA-2713, MESITA-2909: "cuántos puntos se
   * van a mostrar máximo, cincuenta"): the top N of the places inside the
   * screen radius, by Popularity × the Premier factor.
   * `MAP_PLACES_SHOWN_MIN`..`MAX`, whole, default 50.
   */
  placesShown: number;
  /**
   * THE MAP'S DOTS (Pato, MESITA-3980: "only first n places are loaded into
   * carousel but all the small dots are already in the map"): how many of
   * the ranked places the map marks in all. The top `placesShown` are full
   * pins with cards; the places after them, up to this many, are small dots
   * — a mark that says "zoom in here", no card, no label.
   * `MAP_DOTS_SHOWN_MIN`..`MAX`, whole, default 200; at or under
   * `placesShown` there are no dots.
   */
  dotsShown: number;
  /**
   * THE CATALOG'S PAGE SIZE (MESITA-2909): Home draws the ranked catalog
   * this many places at a time. `CATALOG_PAGE_SIZE_MIN`..`MAX`, whole,
   * default 20. It replaced `catalogPlacesShown` (MESITA-2727), a cut.
   * UNREAD since MESITA-4517: each lane's `batch` sizes a weave, and the
   * first weave is the page. Still loaded so an old save round-trips.
   */
  catalogPageSize: number;
  // `popularityFloor` moved to `name.popularityFloor` (MESITA-3086, Pato:
  // "Minimum popularity must go to the Name Search, not to the catalog nor
  // map"): Home, the Map and Chat no longer hide a place for its
  // Popularity. Dropped on the next Save.
  // `selectedFactor` (the Selected boost, MESITA-2717) retired with
  // Selected in MESITA-2925: dropped on the next Save.
};

/**
 * Name = two Search-bar boxes. Map Filters never cut this list.
 *   Fast  Autocomplete. googleCount + count (same cap — count is symmetry).
 *   Deep  Three query caps, then concat. Autocomplete → Text → Mesita
 *         Places. Overlaps drop. googleCount is Text Search.
 */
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
  /** Word's Locations (cities, regions) from Autocomplete, consumer bar
   *  only (MESITA-2319). The admin caller never shows them. */
  locations: boolean;
  /** Word is ONE search (MESITA-2322): the consumer bar runs Deep once the
   *  guest has stopped typing this many seconds. The EF returns it. */
  idleSec: number;
  /** Word by Admin: Single Place › Find's own caps (MESITA-2322). */
  admin: NameAdminConfig;
  /**
   * MINIMUM POPULARITY (MESITA-2714; Name-only since MESITA-3086): on the
   * guest Search bar, Google-only places whose Popularity, read at the
   * Popularity root (`params.popularity.root`), is under it sort after the
   * rest; none are removed. `NAME_POPULARITY_FLOOR_MIN`..`MAX`, one
   * decimal, default 2.7 (≈ 4★ × 5 reviews at the cube root); 0 is off.
   */
  popularityFloor: number;
};

export type NameAdminConfig = {
  /** Autocomplete rows. 0 = Find does not call Autocomplete. */
  autoCount: number;
  /** Text Search rows (one page, at most 20). */
  textCount: number;
  /** The page opens listing the Mesita catalogue, as an empty search. */
  emptyQuery: boolean;
};

/** Discovery-wide knobs. Only values that apply across engines belong here. */
export type GeneralConfig = {
  /**
   * Wipe out anything that is not Active. Active is the State-box fact:
   * `business_state === "OPERATIONAL"` on Mesita, Google's
   * `businessStatus` on a Google-only row. Unknown does not clear it — the
   * operator asked for only-active, and a place that cannot prove it is
   * open has not.
   */
  requireActive: boolean;
  /**
   * Home's temporary score overlay on each row's photo (MESITA-4449) is
   * drawn (MESITA-4757, Pato: "toggle if show score data on top of images
   * or if not"). Off unless set (MESITA-6748). Display only: it changes no
   * rank. The catalog EF sends it on every rank answer as `showScores`.
   */
  showScores: boolean;
  // `minReviews` retired (MESITA-2702), and `map.googleMinReviews` with it
  // (MESITA-2721): both dropped on the next Save, never renamed.
};

export type DiscoveryConfig = {
  params: SignalParams;
  general: GeneralConfig;
  map: MapConfig;
  name: NameConfig;
  deep: DeepConfig;
  chat: { prompt: string };
  /** Home › Social (MESITA-4572): how many of the newest events near the
   *  guest the all-places feed shows before it ends. Since MESITA-5588 it
   *  also holds the three parameters that rank a place's likers. */
  social: SocialConfig;
};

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

/** Ceiling for discovery_config.chat.prompt. The console textarea matches it. */
export const CHAT_PROMPT_MAX = 12_000;

/** Google stars top out at 5: the ceiling of `map.minRating`. */
export const MIN_RATING_MAX = 5;

export const MAP_MIN_POPULARITY_MAX = 1;

export const NAME_LANE_COUNT_MAX = 20;
export const NAME_FAST_COUNT_DEFAULT = 5;
export const NAME_GOOGLE_COUNT_DEFAULT = 3;
/** The radius (km) when there is no screen to measure: the Map's fallback,
 *  Chat's read and the Social feed's "near you" circle. A constant since
 *  MESITA-3086 retired `map.radiusKm` (live was 15). */
export const NO_SCREEN_RADIUS_KM = 15;
/** `map.placesShown` bounds (MESITA-2909). */
export const MAP_PLACES_SHOWN_MIN = 1;
export const MAP_PLACES_SHOWN_MAX = 200;
export const MAP_PLACES_SHOWN_DEFAULT = 50;
/** `map.dotsShown` bounds (MESITA-3980). */
export const MAP_DOTS_SHOWN_MIN = 0;
export const MAP_DOTS_SHOWN_MAX = 1000;
export const MAP_DOTS_SHOWN_DEFAULT = 200;
/** `map.catalogPageSize` bounds (MESITA-2909). */
export const CATALOG_PAGE_SIZE_MIN = 5;
export const CATALOG_PAGE_SIZE_MAX = 100;
export const CATALOG_PAGE_SIZE_DEFAULT = 20;
/** `name.popularityFloor` bounds, in Popularity's own units (the Catalog
 *  root's, MESITA-3083: at the cube root 2.7 ≈ reviews × stars of 19).
 *  It was `map.popularityFloor` until MESITA-3086. */
export const NAME_POPULARITY_FLOOR_MIN = 0;
export const NAME_POPULARITY_FLOOR_MAX = 20;
export const NAME_POPULARITY_FLOOR_DEFAULT = 2.7;
/** The Map's reload throttle (s): the consumer clamps to the same 0.5–10. */
export const MAP_RELOAD_IDLE_SEC_MIN = 0.5;
export const MAP_RELOAD_IDLE_SEC_MAX = 10;
export const MAP_RELOAD_IDLE_SEC_DEFAULT = 1.5;
/** Min share of the last-reload screen a guest move must cover (MESITA-2732). */
export const MAP_RELOAD_MIN_VIEWPORT_PCT_MIN = 0;
export const MAP_RELOAD_MIN_VIEWPORT_PCT_MAX = 50;
export const MAP_RELOAD_MIN_VIEWPORT_PCT_DEFAULT = 15;

/** How many pins is the GUEST's question (How many, on the Filters sheet),
 *  never a knob here — the operator only decides IF Google may be called. */
export const DEFAULT_MAP: MapConfig = {
  minRating: 0,
  minReviews: 0,
  minPopularity: 0,
  reloadIdleSec: MAP_RELOAD_IDLE_SEC_DEFAULT,
  reloadMinViewportPct: MAP_RELOAD_MIN_VIEWPORT_PCT_DEFAULT,
  popularityRoot: POPULARITY_ROOT_DEFAULT,
  placesShown: MAP_PLACES_SHOWN_DEFAULT,
  dotsShown: MAP_DOTS_SHOWN_DEFAULT,
  catalogPageSize: CATALOG_PAGE_SIZE_DEFAULT,
};

export const DEFAULT_NAME_FAST: NameFastConfig = {
  googleCount: NAME_FAST_COUNT_DEFAULT,
  count: NAME_FAST_COUNT_DEFAULT,
};

export const DEFAULT_NAME_DEEP: NameDeepConfig = {
  autoCount: NAME_GOOGLE_COUNT_DEFAULT,
  googleCount: NAME_GOOGLE_COUNT_DEFAULT,
};

/** Word's idle bounds (seconds). */
export const NAME_IDLE_SEC_MIN = 0.3;
export const NAME_IDLE_SEC_MAX = 5;
export const NAME_ADMIN_TEXT_MAX = 20;

/** Find's behaviour before these knobs existed: no Autocomplete, a Text
 *  Search page of 20, the catalogue on an empty query. The Mesita name
 *  rows (`mesitaCount`) left with the Mesita Name lane (MESITA-2896). */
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
  // ON by default (Pato, 2026-08-29). A closed place is not a search
  // result, and the live blob predates the key — so the default is what
  // every surface reads until the operator says otherwise.
  requireActive: true,
  // OFF (MESITA-6748, Pato: "hide the scores, but in admin discovery keep
  // a switch"): the overlay is a debug readout, shown only once the
  // operator turns Admin › Discovery › Score overlay on.
  showScores: false,
};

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

export const DISCOVERY_DEFAULTS: DiscoveryConfig = {
  params: DEFAULT_SIGNAL_PARAMS,
  general: DEFAULT_GENERAL,
  map: DEFAULT_MAP,
  name: DEFAULT_NAME,
  deep: DEFAULT_DEEP,
  chat: { prompt: "" },
  social: DEFAULT_SOCIAL,
};

/** What a failed config read serves: the defaults, the score overlay OFF
 *  (pinned here too, so a later default change cannot show it on a read
 *  error). */
export const DISCOVERY_READ_FAILED: DiscoveryConfig = {
  ...DISCOVERY_DEFAULTS,
  general: { ...DEFAULT_GENERAL, showScores: false },
};


export function normalizeDeepConfig(raw: unknown): DeepConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    limit: Math.round(num(r.limit, DEFAULT_DEEP.limit, DEEP_LIMIT_MIN, DEEP_LIMIT_MAX)),
    minSimilarity: Math.round(num(r.minSimilarity, DEFAULT_DEEP.minSimilarity, 0, 1) * 100) / 100,
  };
}

/** The reason a SAVED chat prompt is refused, or null. A save over
 *  `CHAT_PROMPT_MAX` is 400, not silently cut; `normalizeChatPrompt` keeps its
 *  slice for rows read back. */
export function chatPromptError(raw: unknown): string | null {
  const prompt = asRecord(raw).prompt;
  if (typeof prompt === "string" && prompt.length > CHAT_PROMPT_MAX) {
    return `chat.prompt is ${prompt.length} characters; the limit is ${CHAT_PROMPT_MAX}`;
  }
  return null;
}

export function normalizeChatPrompt(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.slice(0, CHAT_PROMPT_MAX);
}

export function normalizeGeneralConfig(raw: unknown): GeneralConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    requireActive: bool(r.requireActive, DEFAULT_GENERAL.requireActive),
    showScores: bool(r.showScores, DEFAULT_GENERAL.showScores),
  };
}

export function normalizeNameConfig(raw: unknown): NameConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  const fast = (r.fast ?? {}) as Record<string, unknown>;
  const deep = (r.deep ?? {}) as Record<string, unknown>;
  const fastCount = Math.round(
    num(fast.count, DEFAULT_NAME_FAST.count, 0, NAME_LANE_COUNT_MAX),
  );
  return {
    fast: {
      googleCount: Math.round(
        num(
          fast.googleCount ?? fast.count,
          fastCount,
          0,
          NAME_LANE_COUNT_MAX,
        ),
      ),
      count: fastCount,
    },
    deep: {
      autoCount: Math.round(
        num(
          deep.autoCount,
          DEFAULT_NAME_DEEP.autoCount,
          0,
          NAME_LANE_COUNT_MAX,
        ),
      ),
      googleCount: Math.round(
        num(
          deep.googleCount,
          DEFAULT_NAME_DEEP.googleCount,
          0,
          NAME_LANE_COUNT_MAX,
        ),
      ),
    },
    locations: bool(r.locations, DEFAULT_NAME.locations),
    idleSec: Math.round(
      num(r.idleSec, DEFAULT_NAME.idleSec, NAME_IDLE_SEC_MIN, NAME_IDLE_SEC_MAX) * 10,
    ) / 10,
    admin: normalizeNameAdmin(r.admin),
    popularityFloor: Math.round(
      num(
        r.popularityFloor,
        DEFAULT_NAME.popularityFloor,
        NAME_POPULARITY_FLOOR_MIN,
        NAME_POPULARITY_FLOOR_MAX,
      ) * 10,
    ) / 10,
  };
}

function normalizeNameAdmin(raw: unknown): NameAdminConfig {
  const a = (raw ?? {}) as Record<string, unknown>;
  return {
    autoCount: Math.round(
      num(a.autoCount, DEFAULT_NAME_ADMIN.autoCount, 0, NAME_LANE_COUNT_MAX),
    ),
    textCount: Math.round(
      num(a.textCount, DEFAULT_NAME_ADMIN.textCount, 1, NAME_ADMIN_TEXT_MAX),
    ),
    emptyQuery: bool(a.emptyQuery, DEFAULT_NAME_ADMIN.emptyQuery),
  };
}

export function normalizeMapConfig(raw: unknown): MapConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    minRating: Math.round(
      num(r.minRating, DEFAULT_MAP.minRating, 0, MIN_RATING_MAX) * 10,
    ) / 10,
    minReviews: Math.round(
      num(r.minReviews, DEFAULT_MAP.minReviews, 0, 100_000),
    ),
    minPopularity: Math.round(
      num(
        r.minPopularity,
        DEFAULT_MAP.minPopularity,
        0,
        MAP_MIN_POPULARITY_MAX,
      ) * 100,
    ) / 100,
    reloadIdleSec: Math.round(
      num(
        r.reloadIdleSec,
        DEFAULT_MAP.reloadIdleSec,
        MAP_RELOAD_IDLE_SEC_MIN,
        MAP_RELOAD_IDLE_SEC_MAX,
      ) * 100,
    ) / 100,
    reloadMinViewportPct: Math.round(
      num(
        r.reloadMinViewportPct,
        DEFAULT_MAP.reloadMinViewportPct,
        MAP_RELOAD_MIN_VIEWPORT_PCT_MIN,
        MAP_RELOAD_MIN_VIEWPORT_PCT_MAX,
      ) * 10,
    ) / 10,
    // Rebuilt key by key: a retired key (`googlePull`, `pinCount`, `supers`,
    // the reload km/sec pair, the 20/40/60 stops, `googleFill`, the four
    // source switches, `catalogPlacesShown`, `selectedFactor`, and since
    // MESITA-3086 `radiusKm` and `popularityFloor`) is dropped on
    // the next save.
    popularityRoot: Math.round(
      num(r.popularityRoot, DEFAULT_MAP.popularityRoot, POPULARITY_ROOT_MIN, POPULARITY_ROOT_MAX) * 100,
    ) / 100,
    placesShown: Math.round(
      num(r.placesShown, DEFAULT_MAP.placesShown, MAP_PLACES_SHOWN_MIN, MAP_PLACES_SHOWN_MAX),
    ),
    dotsShown: Math.round(
      num(r.dotsShown, DEFAULT_MAP.dotsShown, MAP_DOTS_SHOWN_MIN, MAP_DOTS_SHOWN_MAX),
    ),
    catalogPageSize: Math.round(
      num(r.catalogPageSize, DEFAULT_MAP.catalogPageSize, CATALOG_PAGE_SIZE_MIN, CATALOG_PAGE_SIZE_MAX),
    ),
  };
}

/** Round to the field's own decimals so a float cannot leave the page dirty. */
function boundedParam(
  raw: unknown,
  fallback: number,
  b: { min: number; max: number; decimals: number },
): number {
  const factor = 10 ** b.decimals;
  return Math.round(num(raw, fallback, b.min, b.max) * factor) / factor;
}

/**
 * The signal numbers. Rebuilt field by field, so a stored bag
 * from the retired deck (maxKm, kneeKm, timing, category, priorRating, …)
 * or the retired calibration (proximity.halfDistanceKm,
 * popularity.referenceRating/referenceReviews, MESITA-2347), the linear
 * `balance` (MESITA-2428), the weights table `modes` (MESITA-2687) or
 * `proximity.reachKm` / `selected` (MESITA-2703) is dropped on the next
 * save. `proximity.halfKm` (the half distance, MESITA-2909) and
 * `proximity.exponent` (MESITA-3083) are the proximity fields read;
 * `radiusDivisor` (MESITA-2720, retired by MESITA-2909) and
 * `catalogRadiusDivisor` (MESITA-2727/2776) drop. `popularity.root` is the
 * one popularity field (MESITA-3083); `halfReviews`, read by nothing,
 * drops with it. A missing key reads its default: a row stored before a
 * knob existed never resets the others (keys are added, never renamed).
 */
/** One bounded value that reports: absent → the fallback, silently; not a
 *  number (null included) → the fallback, reported; out of bounds →
 *  clamped, reported. Rounded to the field's decimals either way. */
function reportedParam(
  raw: unknown,
  fallback: number,
  b: { min: number; max: number; decimals: number },
  key: string,
  onClamp?: OnClamp,
): number {
  const factor = 10 ** b.decimals;
  if (raw === undefined) return Math.round(fallback * factor) / factor;
  const n = typeof raw === "number" ? raw : (raw === null || raw === "" ? Number.NaN : Number(raw));
  if (!Number.isFinite(n)) {
    onClamp?.(key, raw);
    return Math.round(fallback * factor) / factor;
  }
  if (n < b.min || n > b.max) onClamp?.(key, raw);
  return Math.round(Math.min(b.max, Math.max(b.min, n)) * factor) / factor;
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

/**
 * The recipe rows (MESITA-4454, MESITA-4517, MESITA-5162). A missing row or
 * field reads the recipe table; a retired row is dropped. A null distance
 * number reads its default and is reported (L-1). Every organic row's
 * Premier exponent is 0 whatever is stored (C1): a plan never moves the
 * organic list. The Map leaves distance out at ranking time (`recipeFor`).
 * Pay and Credits keep PAYMENT_ROW_FIELDS (MESITA-6911): the rest is the table's.
 */
export function normalizeRecipes(raw: unknown, onClamp?: OnClamp): Recipes {
  const r = asRecord(raw);
  const out = {} as Recipes;
  for (const row of RECIPE_ROWS) {
    const v = asRecord(r[row] ?? fallbackRow(r, row));
    const d = DEFAULT_RECIPES[row];
    const key = (f: string) => `params.recipes.${row}.${f}`;
    if (isPaymentRow(row)) {
      out[row] = {
        ...d,
        halfKm: reportedParam(v.halfKm, d.halfKm as number, RECIPE_BOUNDS.halfKm, key("halfKm"), onClamp),
        distanceExp: reportedParam(v.distanceExp, d.distanceExp as number, RECIPE_BOUNDS.distanceExp, key("distanceExp"), onClamp),
        premierExp: reportedParam(v.premierExp, d.premierExp, RECIPE_BOUNDS.premierExp, key("premierExp"), onClamp),
        offersExp: reportedParam(v.offersExp, d.offersExp, RECIPE_BOUNDS.offersExp, key("offersExp"), onClamp),
        batch: reportedParam(v.batch, d.batch as number, RECIPE_BOUNDS.batch, key("batch"), onClamp),
      };
      continue;
    }
    out[row] = {
      halfKm: reportedParam(v.halfKm, d.halfKm as number, RECIPE_BOUNDS.halfKm, key("halfKm"), onClamp),
      distanceExp: reportedParam(v.distanceExp, d.distanceExp as number, RECIPE_BOUNDS.distanceExp, key("distanceExp"), onClamp),
      googleExp: reportedParam(v.googleExp, d.googleExp, RECIPE_BOUNDS.googleExp, key("googleExp"), onClamp),
      starsExp: reportedParam(v.starsExp, d.starsExp ?? 0, RECIPE_BOUNDS.starsExp, key("starsExp"), onClamp),
      foursquareExponent: reportedParam(
        v.foursquareExponent,
        d.foursquareExponent,
        RECIPE_BOUNDS.foursquareExponent,
        key("foursquareExponent"),
        onClamp,
      ),
      premierExp: isOrganicRow(row)
        ? 0
        : reportedParam(v.premierExp, d.premierExp, RECIPE_BOUNDS.premierExp, key("premierExp"), onClamp),
      offersExp: offersOpen(row)
        ? reportedParam(v.offersExp, d.offersExp, RECIPE_BOUNDS.offersExp, key("offersExp"), onClamp)
        : 0,
      // Every lane (MESITA-5250). A row with no timingExp reads the table's
      // seed; a legacy timingFactor (MESITA-5242, 1–20) is not read and is
      // dropped on the next save.
      timingExp: v.timingExp === undefined
        ? d.timingExp ?? TIMING_EXP_DEFAULT
        : reportedParam(v.timingExp, d.timingExp ?? TIMING_EXP_DEFAULT, RECIPE_BOUNDS.timingExp, key("timingExp"), onClamp),
      batch: reportedParam(v.batch, d.batch as number, RECIPE_BOUNDS.batch, key("batch"), onClamp),
    };
  }
  return out;
}

/** `params.mix` (MESITA-4454); a missing key reads its default. */
export function normalizeMix(raw: unknown, onClamp?: OnClamp): MixParams {
  const r = asRecord(raw);
  const t = asRecord(r.temperature);
  const temp = (mode: RankMode) =>
    reportedParam(t[mode], DEFAULT_MIX.temperature[mode], MIX_BOUNDS.temperature, `params.mix.temperature.${mode}`, onClamp);
  return {
    // A stored `temperature.family` (Home Family, removed by MESITA-5181)
    // is not read; the next admin save drops it.
    temperature: { nearby: temp("nearby"), popular: temp("popular") },
    adEvery: reportedParam(r.adEvery, DEFAULT_MIX.adEvery, MIX_BOUNDS.adEvery, "params.mix.adEvery", onClamp),
    growthWeightCap: reportedParam(
      r.growthWeightCap,
      DEFAULT_MIX.growthWeightCap,
      MIX_BOUNDS.growthWeightCap,
      "params.mix.growthWeightCap",
      onClamp,
    ),
    premierMultiplier: reportedParam(
      r.premierMultiplier,
      DEFAULT_MIX.premierMultiplier,
      MIX_BOUNDS.premierMultiplier,
      "params.mix.premierMultiplier",
      onClamp,
    ),
  };
}

export function normalizeSignalParams(raw: unknown, onClamp?: OnClamp): SignalParams {
  const r = (raw ?? {}) as Record<string, unknown>;
  const prox = (r.proximity ?? {}) as Record<string, unknown>;
  const pop = (r.popularity ?? {}) as Record<string, unknown>;
  const shuffle = (r.shuffle ?? {}) as Record<string, unknown>;
  const d = DEFAULT_SIGNAL_PARAMS;
  return {
    proximity: {
      halfKm: boundedParam(
        prox.halfKm,
        d.proximity.halfKm,
        SIGNAL_PARAM_BOUNDS.halfKm,
      ),
      exponent: boundedParam(
        prox.exponent,
        d.proximity.exponent,
        SIGNAL_PARAM_BOUNDS.exponent,
      ),
    },
    popularity: {
      root: boundedParam(
        pop.root,
        d.popularity.root,
        SIGNAL_PARAM_BOUNDS.root,
      ),
      starsPower: boundedParam(
        pop.starsPower,
        d.popularity.starsPower,
        SIGNAL_PARAM_BOUNDS.starsPower,
      ),
    },
    shuffle: {
      temperature: boundedParam(
        shuffle.temperature,
        d.shuffle.temperature,
        SIGNAL_PARAM_BOUNDS.temperature,
      ),
    },
    recipes: normalizeRecipes(asRecord(raw).recipes, onClamp),
    mix: normalizeMix(asRecord(raw).mix, onClamp),
  };
}

/**
 * Tolerant read: any missing or invalid key falls back to its default, and
 * the top-level blob is rebuilt key by key, so a retired top-level key
 * (`weights`, `weightsByMode`, `engines`, `swipe`, MESITA-2328; `filters`,
 * MESITA-2337; the rails engine's `catalog`, MESITA-2923; `premier`, the
 * business plan prices, MESITA-5423) is ignored on read and dropped on the
 * next save rather than lingering in jsonb forever.
 *
 * Under `params` and `map` the raw object is spread first and the typed keys
 * overlaid (H-2, MESITA-4454): a key this build does not know survives a read
 * and a save, so an older build can never erase `params.recipes` or
 * `params.mix`, and a retired key waits for the migration that deletes it.
 * `onClamp` hears every stored value the recipe or mix normalizer had to
 * replace (DX-f).
 */
export function normalizeDiscoveryConfig(raw: unknown, onClamp?: OnClamp): DiscoveryConfig {
  const r = asRecord(raw);

  return {
    params: { ...asRecord(r.params), ...normalizeSignalParams(r.params, onClamp) },
    general: normalizeGeneralConfig(r.general),
    map: { ...asRecord(r.map), ...normalizeMapConfig(r.map) },
    name: normalizeNameConfig(r.name),
    deep: normalizeDeepConfig(r.deep),
    chat: {
      prompt: normalizeChatPrompt(
        asRecord(r.chat).prompt,
      ),
    },
    social: normalizeSocialConfig(r.social),
  };
}

/** A config read with its row's `updated_at` (the rank response's
 *  `updatedAt`, DX-b) and every value the normalizer replaced. */
export type LoadedDiscoveryConfig = {
  cfg: DiscoveryConfig;
  updatedAt: string | null;
  clamped: Array<{ key: string; raw: unknown }>;
};

/**
 * Load the live config, or the defaults if the row cannot be read.
 *
 * An engine must never fail to serve a deck because a config read failed —
 * falling back to defaults degrades the ordering, while throwing would empty
 * the guest's screen. The read error is logged, not raised. The fallback keeps
 * the score overlay off (`DISCOVERY_READ_FAILED`).
 */
export async function loadDiscoveryConfigWithMeta(
  admin: SupabaseClient,
): Promise<LoadedDiscoveryConfig> {
  const clamped: Array<{ key: string; raw: unknown }> = [];
  try {
    const { data, error } = await admin
      .from("app_config")
      .select("discovery_config, updated_at")
      .eq("id", 1)
      .maybeSingle();
    if (error) {
      console.error("[discovery-config] read:", error.message);
      return { cfg: DISCOVERY_READ_FAILED, updatedAt: null, clamped };
    }
    const row = (data ?? null) as { discovery_config?: unknown; updated_at?: unknown } | null;
    return {
      cfg: normalizeDiscoveryConfig(row?.discovery_config, (key, raw) => clamped.push({ key, raw })),
      updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null,
      clamped,
    };
  } catch (e) {
    console.error("[discovery-config] read threw:", errorMessage(e));
    return { cfg: DISCOVERY_READ_FAILED, updatedAt: null, clamped };
  }
}

/** `loadDiscoveryConfigWithMeta` for a caller that needs the config only. */
export async function loadDiscoveryConfig(
  admin: SupabaseClient,
): Promise<DiscoveryConfig> {
  return (await loadDiscoveryConfigWithMeta(admin)).cfg;
}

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

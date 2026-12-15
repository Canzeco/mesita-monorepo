// `map` — the Map and Catalog pipelines' policy (MESITA-2909): its type,
// bounds, defaults and normalizer, and the no-screen radius. Split from
// discovery-config.ts (MESITA-7032).

import { num } from "../core/config-coerce.ts";
import { POPULARITY_ROOT_DEFAULT, POPULARITY_ROOT_MAX, POPULARITY_ROOT_MIN } from "./pipeline-signals.ts";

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

/** Google stars top out at 5: the ceiling of `map.minRating`. */
export const MIN_RATING_MAX = 5;

export const MAP_MIN_POPULARITY_MAX = 1;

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

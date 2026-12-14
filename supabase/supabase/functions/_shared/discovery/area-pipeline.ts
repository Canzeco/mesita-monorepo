// THE MAP AND CATALOG PIPELINES (Area, MESITA-2302; one pool since
// MESITA-2379; Mesita's places only since MESITA-2872; split in two by
// MESITA-2909). Neither calls Google: Mesita's places are the one source.
//
//   Map (the Search tab)   (point, screen radius)
//     `map_rank_lanes` ranks every ready Mesita place in the circle's box in
//     SQL (MESITA-6206; it walked 10,000 rows by id before) → gates → the
//     Map feed's Popular and Premier lanes with no
//     Proximity (every place in both, MESITA-5150; distance is the screen,
//     never the score, MESITA-5162), woven by their batches like Home's
//     (`weaveLanes`, `FEEDS.map`) → the top `map.placesShown` (ad pins
//     count), then their cards
//     (MESITA-2950); the places after them up to `map.dotsShown` in all come
//     back as bare dots (MESITA-3980)
//   Catalog (Home)         (point or nothing, NO radius)
//     `catalog_rank_lanes` ranks each organic lane with Premier in SQL for
//     the guest's feed (Home Nearby · Home Popular; Home Family is gone,
//     MESITA-5181); `weaveLanes` weaves them, every weave
//     is shuffled by the mode's Temperature with ad slots fixed, places the
//     guest has not been shown first (`shuffleWeaves`, MESITA-5170), and only
//     the first weave's cards are read; the client pages the rest by id. The
//     server stores no order: a reload is a new seed
//
// DISCOVERY RANKING v2 (MESITA-4454, MESITA-5030): every score is one formula
// with a recipe row per lane (`recipeFor`, discovery-config.ts):
// Premier × Google × Foursquare × Offers × Proximity.
// Google popularity is ((1 − w) × stars × reviews + w × growth)^GoogleExp.
// w is 0 with no usable review history. A missing Foursquare score is 1×.
//
// (Pato, MESITA-2909: on the Map distance is a screen, not a sort; the
// Catalog "literal podemos sacar la lista final de todos los lugares en una
// corrida", paged, with Proximity's half distance as its knob.) s is the
// Premier factor, the plan's ×2 · ×3 (area-score.ts). Gates: Family, Radius
// (the Map) and the operational ones the read applies (active, ready); no
// reviews floor (MESITA-2721) and no Popularity floor (Name-only since
// MESITA-3086). The two source switches
// (Mesita Popularity / Mesita Proximity, 20 + 20, MESITA-2703) and the
// Distance penalty (MESITA-2720/2776) retired with the split.
//
// Nothing here writes a row.
//
// Chat (MESITA-2339) does not use the pool: `areaMesitaPlaces` reads every
// ready Mesita place inside `NO_SCREEN_RADIUS_KM`, ranked with the Catalog score
// (Selected only until MESITA-2925).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { applyBboxPredicate, type BboxQuery, haversineKm, nearbyBbox } from "../core/geo.ts";
import { applyGeneralGateQuery, type FilterableQuery } from "./discovery-general-gate.ts";
import { FAMILIES, familiesForPlace } from "../places/place-taxonomy.ts";
import {
  type AreaBounds,
  type AreaCandidate,
  areaScore,
  type AreaContext,
  type AreaDiagnostics,
  type AreaLocation,
  insideBounds,
  type LatLng,
  rankArea,
} from "./area-score.ts";
import { cutAtWeave, POOL_WEAVES, type RankMode, shuffleWeaves, weaveLanes } from "./pipeline-signals.ts";
import { FEEDS, HOME_SPLIT, homeFeedKey, splitBatch } from "./discovery-feeds.ts";
import {
  type DiscoveryConfig,
  isPremierRow,
  LANE_BATCH_MAX,
  laneBatch,
  mixFor,
  NO_SCREEN_RADIUS_KM,
  recipeFor,
  recipeRow,
  type RecipeRow,
  type SignalParams,
} from "./discovery-config.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { finiteOrNull } from "../core/input.ts";
import { premierFactorOf } from "../premier/boost.ts";
import { fetchGrowthTerms, type GrowthTerm } from "./review-growth.ts";
import { availability, placeZone } from "../core/local-time.ts";
import { readPlaces } from "../places/place-read.ts";

/** Which pipeline runs: the Map (the Search tab) or the Catalog (Home),
 *  MESITA-2909. Chat ranks like the Catalog. */
export type AreaSurface = "map" | "catalog";

/** A Mesita row in the pool: active and ready. */
export type PoolRow = Record<string, unknown> & {
  id: string;
  lat?: number | null;
  lng?: number | null;
};

/** A Mesita row as an Area candidate. */
export function mesitaCandidate(row: Record<string, unknown>): AreaCandidate {
  return {
    id: String(row.id ?? ""),
    lat: finiteOrNull(row.lat),
    lng: finiteOrNull(row.lng),
    rating: finiteOrNull(row.google_stars_overall),
    reviewCount: finiteOrNull(row.google_review_count),
    foursquarePopularity: finiteOrNull(row.foursquare_popularity),
    familyKeys: familiesForPlace(row),
    source: "mesita",
    ready: 1,
    reviews: null,
    premierTier: finiteOrNull(row.boost_tier) ?? 0,
    timingX: availabilityOf(row),
  };
}

/** Timing's x (MESITA-5250, MESITA-5421): the row's Rush now, five periods from this hour,
 *  read from its weekly `hours` on its own zone's clock. Null when it has no
 *  hours (Timing reads the 0.01 floor). */
export function availabilityOf(row: Record<string, unknown>, at: Date = new Date()): number | null {
  // Visiting hours (MESITA-5287) weight each usable hour by how busy it is.
  return availability(row.hours, placeZone(row), at, row.visiting_hours ?? null);
}

// ── Locations ───────────────────────────────────────────────────────────

function latLngOrNull(raw: unknown): LatLng | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const lat = finiteOrNull(o.lat);
  const lng = finiteOrNull(o.lng);
  if (lat === null || lng === null) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/** The Map's visible `bounds`, or null when absent or inverted. Any size is
 *  read (Pato, MESITA-2918: "should work doesn't matter how big is the
 *  radius"); the 100 km ceiling that fell back to the operator's radius is gone. */
export function parseAreaBounds(raw: unknown): AreaBounds | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const low = latLngOrNull(o.low);
  const high = latLngOrNull(o.high);
  if (!low || !high) return null;
  if (!(low.lat < high.lat) || !(low.lng < high.lng)) return null;
  return { low, high };
}

/** A centre makes a point; no centre, no location. `radiusKm` gates (the
 *  Map); null does not (the Catalog, MESITA-2909). */
export function resolveAreaLocation(
  center: LatLng | null,
  radiusKm: number | null,
): AreaLocation {
  if (center) return { kind: "point", anchor: center, radiusKm };
  return { kind: "none" };
}

/** The screen radius's floor (km). It has no ceiling (MESITA-2918): the
 *  search is the ring the guest sees, however far out they zoom. */
export const SCREEN_RADIUS_KM_MIN = 0.05;

/** The circle's share of the cross's distance to the nearest edge (Pato,
 *  MESITA-2825: "the edge of the circle must nto be touching the broders,
 *  add border margin"). The web guest app mirrored it as RING_INSET until
 *  MESITA-6289 deleted it. */
export const SCREEN_RING_INSET = 0.9;

/**
 * THE SCREEN RADIUS (MESITA-2504): the distance from the cross to the
 * NEAREST edge of the visible map, in km, so the circle always fits on the
 * screen whatever its shape (Pato, MESITA-2511: "the radiopus muse be same
 * size of the smaller radious … horizontal is usually smaller, but not
 * always"). Measured from the cross itself — it sits 45% down, not in the
 * middle — and from the box's middle when the cross is missing or off the
 * box. It was half the width (MESITA-2507), and before that the average of
 * the half-width and half-height. At least SCREEN_RADIUS_KM_MIN, no ceiling
 * (MESITA-2918). Null when the bounds are missing or inverted (the caller
 * falls back to its operator radius). Scaled by
 * SCREEN_RING_INSET first, so the circle stops short of the edge.
 */
export function screenRadiusKm(raw: unknown, cross?: LatLng | null): number | null {
  const b = parseAreaBounds(raw);
  if (!b) return null;
  const inside = cross && insideBounds(cross, b);
  const c = inside ? cross : mid(b.low, b.high);
  const r = Math.min(
    haversineKm(c.lat, c.lng, c.lat, b.low.lng),
    haversineKm(c.lat, c.lng, c.lat, b.high.lng),
    haversineKm(c.lat, c.lng, b.low.lat, c.lng),
    haversineKm(c.lat, c.lng, b.high.lat, c.lng),
  );
  if (!Number.isFinite(r)) return null;
  return Math.max(SCREEN_RADIUS_KM_MIN, r * SCREEN_RING_INSET);
}

function mid(a: LatLng, b: LatLng): LatLng {
  return { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
}

// ── The pool ────────────────────────────────────────────────────────────

export type AreaPoolDeps<T extends PoolRow> = {
  location: AreaLocation;
  /** The Family gate's requested families; empty = every family. */
  families: readonly string[];
  /** The caller's Mesita read (gates pushed down, `mesitaPoolQuery`). */
  mesitaRows: readonly T[];
  cfg: Pick<DiscoveryConfig, "general" | "map" | "params">;
  /** Which pipeline runs (MESITA-2909). Required, so a new caller has to
   *  choose. */
  surface: AreaSurface;
  /** The Catalog's mode (MESITA-4454): which recipe rows score. Absent =
   *  popular. The Map reads its own rows; a picked city's Home list scores
   *  with them too (`map`, MESITA-6912). */
  mode?: RankMode | "map";
  /** A Catalog fill's ad-slot ids (M-c): scored with the mode's Inorganic
   *  row and marked `ad`. */
  adIds?: readonly string[];
  /** A Catalog place's lane (MESITA-4517): id → the recipe row it was
   *  woven from. A named organic row scores that card; absent = the mode's
   *  default organic row. Ads still follow `adIds`. */
  laneOf?: Readonly<Record<string, RecipeRow>>;
  /** Review-growth terms for this rank. Absent: established base only. */
  growth?: ReadonlyMap<string, GrowthTerm>;
};

/** The breakdown a pool place carries (diagnostics only, no card draws it). */
export type AreaPoolDiagnostics = AreaDiagnostics & {
  /** Km from the anchor, 1 decimal; null with no point (MESITA-2830). */
  distanceKm: number | null;
  /** The half distance Proximity read (km); null on the Map (MESITA-2909). */
  halfKm: number | null;
};

/** `ad: true` when a Pro or Max place sits in an ad slot (the Inorganic
 *  lane, MESITA-4454): the only places that wear the blue seal (every Pro or Max place reads
 *  "Promoted", MESITA-6389). A place with no plan
 *  can fill an ad slot too (MESITA-5150) and shows as a plain card. */
export type AreaPoolPlace = Record<string, unknown> & {
  id: string;
  area: AreaPoolDiagnostics;
  ad?: true;
  /** The recipe row that scored this card (MESITA-4517); the score tag
   *  names it. */
  lane?: RecipeRow;
};

export type AreaPoolSummary = {
  /** Mesita rows the pipeline read, before its gates. */
  read: number;
  /** Rows that passed the gates and were ranked, before any cut. */
  ranked: number;
  returned: number;
  /** Which pipeline ran and the numbers it read (MESITA-2909). */
  surface: AreaSurface;
  halfKm: number | null;
  /** The Map's cut; null on the Catalog, which returns the whole list. */
  placesShown: number | null;
  /** The Catalog's page size; null on the Map. */
  pageSize: number | null;
  /** Places returned in ad slots (MESITA-4454). */
  ads: number;
};

function roundedKm(location: AreaLocation, lat: unknown, lng: unknown): number | null {
  if (location.kind !== "point") return null;
  const km = haversineKm(location.anchor.lat, location.anchor.lng, finiteOrNull(lat), finiteOrNull(lng));
  return Number.isFinite(km) ? Math.round(km * 10) / 10 : null;
}

/** `map.placesShown` when a caller's cfg predates it. */
const AREA_PLACES_SHOWN_FALLBACK = 50;

/** A Map dot (MESITA-3980): a ranked place past `map.placesShown`, up to
 *  `map.dotsShown` in all. Where it is and nothing else: no card is read
 *  for it, so a dot says "zoom in here" and never opens. */
export type MapDot = { id: string; lat: number; lng: number; premier: boolean };

/** The Map's dots out of its woven order: ranks `shown`..`dotsShown`, and
 *  only the ones with real coordinates. `at` says where an id sits and
 *  whether it holds a plan (a paid tier paints the dot red, as it does a
 *  pin, MESITA-3992). */
function mapDots(
  order: readonly string[],
  shown: number,
  dotsShown: number | undefined,
  at: (id: string) => { lat: unknown; lng: unknown; premier: boolean } | null,
): MapDot[] {
  const total = typeof dotsShown === "number" && Number.isFinite(dotsShown) ? dotsShown : 0;
  if (total <= shown) return [];
  const dots: MapDot[] = [];
  for (const id of order.slice(Math.max(0, shown), total)) {
    const where = at(id);
    if (!where || where.lat == null || where.lng == null) continue;
    const lat = Number(where.lat);
    const lng = Number(where.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    dots.push({ id, lat, lng, premier: where.premier });
  }
  return dots;
}
/** `map.catalogPageSize` when a caller's cfg predates it. */
const CATALOG_PAGE_SIZE_FALLBACK = 20;

/** A Pro or Max place: the only kind that wears the blue seal in an ad slot (MESITA-5150). */
const isPaid = (c: AreaCandidate) => c.premierTier === 1 || c.premierTier === 2;

type Lane<T> = {
  item: { candidate: AreaCandidate; place: T & { distance_km: number | null } };
  area: ReturnType<typeof rankArea>[number]["area"];
  ad: boolean;
  /** A Catalog card's named lane (MESITA-4517). */
  row?: RecipeRow;
};

/**
 * The Map or Catalog pool: the caller's Mesita read gated, scored and ranked,
 * every place carrying its `area` breakdown. The Map ranks its feed's Organic
 * and Inorganic lanes, weaves them by their batches and `params.mix.adEvery`
 * (`weaveLanes`, MESITA-5151) and keeps the top `map.placesShown`, ad pins
 * included; ties by id. The
 * Catalog (a fill, and tests) scores every place with the mode's Organic row,
 * and `adIds` with its Inorganic row, best first.
 */
export function selectAreaPool<T extends PoolRow>(
  deps: AreaPoolDeps<T>,
): Promise<{ places: AreaPoolPlace[]; summary: AreaPoolSummary; dots: MapDot[] }> {
  const catalog = deps.surface === "catalog";
  const mode = catalog ? deps.mode ?? "popular" : "map";
  // The Map is one feed, Popular + Premier with no Proximity; a family chip
  // only gates it (MESITA-5162).
  const organicRecipe = recipeFor(mode, "organic", deps.cfg);
  const adRecipe = recipeFor(mode, "inorganic", deps.cfg);
  const ctx = (recipe: AreaContext["recipe"]): AreaContext => ({
    location: deps.location,
    families: deps.families,
    recipe,
    ties: catalog ? "distance" : "id",
    growth: deps.growth,
    growthWeightCap: mixFor(deps.cfg).growthWeightCap,
    premierMultiplier: mixFor(deps.cfg).premierMultiplier,
  });
  const items = deps.mesitaRows.map((row) => ({
    candidate: mesitaCandidate(row),
    place: { ...row, distance_km: roundedKm(deps.location, row.lat, row.lng) },
  }));
  const organic = rankArea(items, (item) => item.candidate, ctx(organicRecipe));
  let lanes: Lane<T>[];
  if (catalog) {
    const ads = new Set(deps.adIds ?? []);
    // An ad card scores with Premier when the rank named it (MESITA-4548,
    // MESITA-5162), else the mode's inorganic row (Premier too).
    const adRowOf = (id: string): RecipeRow | null => {
      const row = deps.laneOf?.[id];
      return row !== undefined && isPremierRow(row) ? row : null;
    };
    const adArea = new Map<string, Lane<T>["area"]>();
    const adGroups = new Map<RecipeRow | null, typeof items>();
    // An ad-slot place with no plan (MESITA-5150) is not in `adIds` but its
    // `laneOf` names Premier: it scores with that row, unmarked.
    const slot = (id: string) => ads.has(id) || adRowOf(id) !== null;
    for (const i of items) {
      if (!slot(i.candidate.id)) continue;
      const k = adRowOf(i.candidate.id);
      adGroups.set(k, [...(adGroups.get(k) ?? []), i]);
    }
    for (const [row, members] of adGroups) {
      for (const r of rankArea(members, (item) => item.candidate, ctx(row ? recipeRow(row, deps.cfg) : adRecipe))) {
        adArea.set(r.item.candidate.id, r.area);
      }
    }
    // A named organic lane scores its own cards (MESITA-4517).
    const laneOf = deps.laneOf ?? {};
    const laneArea = new Map<string, { area: Lane<T>["area"]; row: RecipeRow }>();
    const rows = new Set(Object.values(laneOf).filter((row) => !isPremierRow(row)));
    for (const row of rows) {
      const members = items.filter((i) => laneOf[i.candidate.id] === row && !slot(i.candidate.id));
      if (members.length === 0) continue;
      for (const r of rankArea(members, (item) => item.candidate, ctx(recipeRow(row, deps.cfg)))) {
        laneArea.set(r.item.candidate.id, { area: r.area, row });
      }
    }
    lanes = organic.map((r) => {
      const id = r.item.candidate.id;
      const a = adArea.get(id);
      if (a) return { item: r.item, area: a, ad: ads.has(id) && isPaid(r.item.candidate), row: adRowOf(id) ?? undefined };
      const l = laneArea.get(id);
      return l ? { item: r.item, area: l.area, ad: false, row: l.row } : { ...r, ad: false };
    });
  } else {
    // The Map's Premier lane: every place (MESITA-5150), a plan winning by
    // its factor ^ Premier exponent; the screen is its cut. The two lanes are
    // woven by their batches like Home's (MESITA-5151): the organic batch is
    // claimed first, then one inorganic place after every cadence organic
    // places, at most the inorganic batch per weave.
    const inorganic = rankArea(items, (item) => item.candidate, ctx(adRecipe));
    const merged = weaveMap(
      organic.map((r) => r.item.candidate.id),
      inorganic.map((r) => r.item.candidate.id),
      deps.cfg,
    );
    const adIds = new Set(merged.adIds);
    const orgById = new Map(organic.map((r) => [r.item.candidate.id, r] as const));
    const adById = new Map(inorganic.map((r) => [r.item.candidate.id, r] as const));
    lanes = merged.order.flatMap((id) => {
      const inSlot = adIds.has(id);
      const r = inSlot ? adById.get(id) : orgById.get(id);
      return r ? [{ ...r, ad: inSlot && isPaid(r.item.candidate) }] : [];
    });
  }
  const shown = deps.cfg.map.placesShown ?? AREA_PLACES_SHOWN_FALLBACK;
  const kept = catalog ? lanes : lanes.slice(0, Math.max(0, shown));
  const places = kept.map(({ item, area, ad, row }) => {
    const { distanceKm: km, ...diagnostics } = area;
    // The score tag prints it beside Proximity (MESITA-2830).
    const distanceKm = km === null ? null : Math.round(km * 100) / 100;
    const halfKm = (row ? recipeRow(row, deps.cfg) : ad ? adRecipe : organicRecipe).halfKm;
    return {
      ...item.place,
      ...(ad ? { ad: true } : {}),
      ...(catalog && row ? { lane: row } : {}),
      area: { ...diagnostics, distanceKm, halfKm },
    } as AreaPoolPlace;
  });
  const summary: AreaPoolSummary = {
    read: deps.mesitaRows.length,
    ranked: organic.length,
    returned: places.length,
    surface: deps.surface,
    halfKm: organicRecipe.halfKm,
    placesShown: catalog ? null : shown,
    pageSize: catalog ? catalogPageSize(deps.cfg.map) : null,
    ads: places.filter((p) => p.ad === true).length,
  };
  const laneById = new Map(lanes.map((l) => [l.item.candidate.id, l.item] as const));
  const dots = catalog ? [] : mapDots(lanes.map((l) => l.item.candidate.id), shown, deps.cfg.map.dotsShown, (id) => {
    const item = laneById.get(id);
    return item ? { lat: item.place.lat, lng: item.place.lng, premier: isPaid(item.candidate) } : null;
  });
  return Promise.resolve({ places, summary, dots });
}

/** The Map feed's two lanes woven by their batches (MESITA-5151): the
 *  organic batch first, then one inorganic place after every
 *  `params.mix.adEvery` organic places, at most the inorganic batch per
 *  weave. One weave for both callers: `selectAreaPool` (rows ranked here)
 *  and `selectMapPool` (ids ranked by `map_rank_lanes`). */
export function weaveMap(
  organicIds: readonly string[],
  inorganicIds: readonly string[],
  cfg: Pick<DiscoveryConfig, "params">,
): ReturnType<typeof weaveLanes> {
  const feed = FEEDS.map;
  return weaveLanes(
    [{ key: feed.organic[0], ids: [...organicIds], batch: laneBatch(recipeFor("map", "organic", cfg)) }],
    { key: feed.inorganic, ids: [...inorganicIds], batch: laneBatch(recipeFor("map", "inorganic", cfg)) },
    mixFor(cfg).adEvery,
  );
}

/** The Catalog's page size: the operator's `map.catalogPageSize`. */
export function catalogPageSize(map: { catalogPageSize?: number }): number {
  const n = map.catalogPageSize;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : CATALOG_PAGE_SIZE_FALLBACK;
}

/** The log line's view of a pool: per-family counts. */
export function areaPoolLogFields(places: readonly AreaPoolPlace[]): {
  families: Record<string, number>;
} {
  const families: Record<string, number> = {};
  for (const p of places) {
    for (const f of p.area.familyKeys) families[f] = (families[f] ?? 0) + 1;
  }
  return { families };
}

// ── The Mesita read ─────────────────────────────────────────────────────

/** The builder `mesitaPoolQuery` needs (supabase-js satisfies it). */
export type MesitaPoolQuery<Q> =
  & FilterableQuery<Q>
  & BboxQuery<Q>
  & {
    not: (col: string, op: string, val: unknown) => Q;
    overlaps: (col: string, val: string[]) => Q;
    order: (col: string, opts?: { ascending?: boolean }) => Q;
  };

/** A supabase-js select, seen structurally: what the EFs hand
 *  `mesitaPoolQuery` (the full generic type is too deep to infer). */
export interface PoolBuilder extends MesitaPoolQuery<PoolBuilder> {
  gt: (col: string, val: unknown) => PoolBuilder;
  in: (col: string, vals: readonly unknown[]) => PoolBuilder;
  limit: (n: number) => PromiseLike<{
    data: unknown[] | null;
    error: { message: string; code?: string } | null;
  }>;
}

/**
 * The Mesita pool in SQL, with the gates PUSHED DOWN so a dense area does
 * not fill the row cap with rows the ranking would drop: ready, active, the
 * requested families, and the radius box around the point (no centre, no
 * box: the Catalog reads the whole catalog, MESITA-2909). Every caller reads
 * the same rows: the Selected cut Chat had died with MESITA-2925.
 */
export function mesitaPoolQuery<Q extends MesitaPoolQuery<Q>>(
  query: Q,
  cfg: Pick<DiscoveryConfig, "general">,
  opts: {
    center: LatLng | null;
    radiusKm: number;
    families?: readonly string[];
  },
): Q {
  let q: Q = query.eq("content_state", "ready");
  q = applyGeneralGateQuery(q, cfg.general);
  if (opts.families && opts.families.length > 0) {
    q = q.overlaps("family_keys", [...opts.families]);
  }
  if (opts.center) {
    q = applyBboxPredicate(
      q,
      nearbyBbox(opts.center.lat, opts.center.lng, opts.radiusKm),
    );
  }
  // A capped pool must be the same slice every time: without an order,
  // Postgres may hand back any N rows once the area holds more than the cap.
  return q.order("id", { ascending: true });
}

// ── The Map's rank (MESITA-6206) and the Catalog's (MESITA-3059) ────────
//
// Neither walks rows any more. Both rank every gated place in one SQL
// statement and read cards only for the ids they keep:
//   - the Map: `map_rank_lanes`, catalog_rank_lanes' bbox variant (the box
//     and the Radius gate, no Proximity, ties by id), answers each lane's
//     first ids, the Pro and Max ids and where each kept place sits; the
//     lanes are woven here (`weaveMap`), the top `map.placesShown` get cards,
//     the next ones up to `map.dotsShown` come back as dots. Until MESITA-6206
//     the Map walked up to 10,000 rows of scoring columns through PostgREST
//     and ranked them here.
//   - the Catalog: `catalog_rank_lanes` ranks every gated place in the whole
//     catalog and answers the ordered ids as one jsonb value (no `max_rows`,
//     no row cap); only the first page's cards are read.
// Cards are read ID_CHUNK ids per `.in()`, in parallel (pass 2), and scored
// here for their `area` breakdown.
/** Pass-1 page size: PostgREST's `max_rows` (config.toml). */
export const CATALOG_SCAN_PAGE = 1000;
/** Pass-1 page cap: 10,000 rows, inside the ~2 s Edge CPU budget. */
export const CATALOG_SCAN_PAGES_MAX = 10;
/** A failed Catalog or Map read: which pass and which page or chunk. */
export class CatalogReadError extends Error {
  constructor(
    readonly pass: 1 | 2,
    /** The pass-1 page or the pass-2 chunk, from 0. */
    readonly at: number,
    readonly pgCode: string | null,
    message: string,
  ) {
    super(message);
  }
}

/** A fresh `profiles` select of these columns, `state = active`. */
export type CatalogRead = (columns: string) => PoolBuilder;

/** The gates both passes push down: the families and, on the Map, the
 *  centre's radius box (no centre, no box: the whole catalog). */
type CatalogGates = {
  families: readonly string[];
  center?: LatLng | null;
  radiusKm?: number;
};

const poolOpts = (g: CatalogGates) => ({
  center: g.center ?? null,
  radiusKm: g.radiusKm ?? 0,
  families: g.families,
});

/** Pass 2: the cards for these ids, chunked, in parallel, same gates. */
export async function cardsForIds(
  read: CatalogRead,
  cfg: Pick<DiscoveryConfig, "general">,
  gates: CatalogGates,
  cardColumns: string,
  ids: readonly string[],
): Promise<{ rows: unknown[]; chunks: number }> {
  const parts = chunked([...ids], ID_CHUNK);
  const results = await Promise.all(parts.map(async (chunk, i) => {
    // `limit` is the builder's await point; a chunk never holds more rows.
    const { data, error } = await mesitaPoolQuery(read(cardColumns), cfg, poolOpts(gates))
      .in("id", chunk).limit(chunk.length);
    if (error) throw new CatalogReadError(2, i, error.code ?? null, error.message);
    return data ?? [];
  }));
  return { rows: results.flat(), chunks: parts.length };
}

type RankedPoolDeps<T extends PoolRow> = {
  read: CatalogRead;
  cfg: Pick<DiscoveryConfig, "general" | "map" | "params">;
  families: readonly string[];
  cardColumns: string;
  /** Shapes pass 2's raw rows (the EF's `wirePlaces`). */
  wire: (rows: unknown[]) => T[];
  /** `discovery_growth_bases`. Absent: the Map scores on the established base. */
  growthBases?: CatalogRankRpc;
};

/** A SQL rank through supabase-js's `rpc`: `catalog_rank_lanes` (MESITA-4454). */
export type CatalogRankRpc = (
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;

/** The family slugs a place must hold one of to pass the Family gate:
 *  every catalog family but Undefined (`knownFamilies`). */
const KNOWN_FAMILY_SLUGS: readonly string[] = FAMILIES
  .map((f) => f.slug as string)
  .filter((s) => s !== "undefined");

function gateArgs(
  cfg: Pick<DiscoveryConfig, "general" | "params">,
  location: AreaLocation,
  families: readonly string[],
) {
  const anchor = location.kind === "point" ? location.anchor : null;
  return {
    p_lat: anchor?.lat ?? null,
    p_lng: anchor?.lng ?? null,
    p_families: [...families],
    p_known_families: [...KNOWN_FAMILY_SLUGS],
    p_require_active: cfg.general.requireActive === true,
  };
}

/** One lane's numbers as `catalog_rank_lanes` reads them from p_config. */
function laneConfig(row: ReturnType<typeof recipeRow>) {
  return {
    halfKm: row.halfKm,
    distanceExp: row.distanceExp,
    googleExp: row.googleExp,
    // Absent reads 1, the plain stars × reviews base (MESITA-6911); 0 would leave stars out.
    starsExp: row.starsExp ?? 1,
    premierExp: row.premierExp,
    foursquareExponent: row.foursquareExponent,
    offersExp: row.offersExp,
    timingExp: row.timingExp ?? 0,
  };
}

/** The two plan factors SQL multiplies by (`p_config.premier1` / `premier2`):
 *  Premier's is the operator's multiplier (MESITA-6694), old Max days
 *  max(3, it). */
export function premierFactors(cfg: Pick<DiscoveryConfig, "params">): { premier1: number; premier2: number } {
  const m = mixFor(cfg).premierMultiplier;
  return { premier1: premierFactorOf(1, m), premier2: premierFactorOf(2, m) };
}

/** `catalog_rank_lanes`' arguments (MESITA-4454): the gates, and the mode's
 *  two recipe rows plus the Premier factors as one `p_config` (MESITA-5454:
 *  was 25 positional numbers). Every number comes from the TypeScript
 *  config; SQL owns the arithmetic only. */
export function catalogRankLanesArgs(
  cfg: Pick<DiscoveryConfig, "general" | "map" | "params">,
  location: AreaLocation,
  families: readonly string[],
  mode: RankMode,
  /** Which organic row ranks (the feed's lane, MESITA-5162); absent =
   *  the mode's organic row. */
  organicRow?: RecipeRow,
  /** Which row ranks the ad slots; absent = Premier. */
  adRow?: RecipeRow,
): CatalogRankLanesArgs {
  const org = organicRow ? recipeRow(organicRow, cfg) : recipeFor(mode, "organic", cfg);
  const ad = adRow ? recipeRow(adRow, cfg) : recipeFor(mode, "inorganic", cfg);
  return {
    ...gateArgs(cfg, location, families),
    p_config: {
      organic: laneConfig(org),
      ad: laneConfig(ad),
      ...premierFactors(cfg),
    },
  };
}

export type CatalogRankLaneConfig = ReturnType<typeof laneConfig>;
export type CatalogRankLanesArgs = ReturnType<typeof gateArgs> & {
  p_config: { organic: CatalogRankLaneConfig; ad: CatalogRankLaneConfig; premier1: number; premier2: number };
};

export type CatalogRankSummary = AreaPoolSummary & {
  /** Rows that passed the gates and were ranked (`ranked`). `read` is the
   *  rows the SQL rank read before the Family gate, `returned` the places
   *  emitted after pass 2. */
  total: number;
  /** Pass-2 reads. */
  chunks: number;
  /** Kept ids pass 2 did not return (no backfill from below the cut). */
  missing: number;
  /** True when `order` was cut at CATALOG_ORDER_CAP (MESITA-4462). */
  capped: boolean;
};

/** What the two lanes held (MESITA-4454): the log line's numbers. */
export type CatalogLaneStats = {
  /** Places in the Organic lane. */
  organic: number;
  /** Pro and Max places past the gates (MESITA-5150: the Inorganic lane
   *  ranks every place; these are the ones that read "Promoted"). */
  premier: number;
  /** Places in the Inorganic lane: every gated place since MESITA-5150. */
  inorganicTotal: number;
  /** Ad-slot places on the first page, after the shuffle. */
  adsFirstPage: number;
  /** Places per lane after the weave's dedupe (MESITA-4517, MESITA-4548),
   *  keyed by recipe row. */
  byLane?: Record<string, number>;
};

export type CatalogPool = {
  places: AreaPoolPlace[];
  summary: CatalogRankSummary;
  /** Ranked ids (MESITA-3057), the merged list, every weave shuffled (ad
   *  slots fixed, MESITA-5170), at most CATALOG_ORDER_CAP (MESITA-4462), cut
   *  on a weave boundary.
   *  Home fills cards by id. */
  order: string[];
  /** The Pro and Max ids in ad slots, across the whole `order` (M-6): the
   *  ones that wear the blue seal. An ad slot holding a place with no plan
   *  (MESITA-5150) is only in `laneOf`, under its Inorganic row. */
  adIds: string[];
  /** id → its 1-based rank in the merged order before the shuffle, for the
   *  first page's ids (M-c); it can exceed the page size, since the first
   *  screen draws from deeper weaves (MESITA-5170). */
  preShuffle: Record<string, number>;
  lanes: CatalogLaneStats;
  /** id → the lane it was woven from (MESITA-4517). */
  laneOf: Record<string, RecipeRow>;
  /** Each weave's length (MESITA-4517): the first is the first screen. */
  weaves: number[];
};

/** Home follows `order` by id. Past this the answer stops and `summary.capped`
 *  says so (MESITA-4462); the catalog itself is not cut. */
export const CATALOG_ORDER_CAP = 1000;

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** One feed per Home chip (MESITA-5162): its organic lanes and Premier,
 *  from the one feed definition the admin's Feeds box mirrors
 *  (discovery-feeds.ts). */
const homeFeed = (mode: RankMode) => {
  const f = FEEDS[homeFeedKey(mode)];
  return { organic: f.organic as readonly RecipeRow[], inorganic: f.inorganic as RecipeRow };
};

/** A feed's lanes, ranked and woven (MESITA-5162): Home's rank. One SQL
 *  call per organic lane, each ranking Premier too (every place,
 *  MESITA-5150); Premier's order is the same in every answer, so the first
 *  one's is woven. `premier` is the Pro and Max ids, the ones that read
 *  "Promoted". An organic lane gives its batch split by the feed's organic lane
 *  count (`splitBatch`; every Home feed has one since MESITA-5181).
 *  `answer` is the first SQL answer. */
export async function weaveCatalog(
  rankLanes: CatalogRankRpc,
  cfg: Pick<DiscoveryConfig, "general" | "map" | "params">,
  location: AreaLocation,
  families: readonly string[],
  mode: RankMode,
): Promise<{
  answer: Record<string, unknown>;
  organicLanes: Array<{ key: RecipeRow; ids: string[]; batch: number }>;
  premier: string[];
  woven: ReturnType<typeof weaveLanes>;
}> {
  const feed = homeFeed(mode);
  const rankWith = async (organicRow: RecipeRow, adRow: RecipeRow) => {
    const { data, error } = await rankLanes(catalogRankLanesArgs(cfg, location, families, mode, organicRow, adRow));
    if (error) throw new CatalogReadError(1, 0, error.code ?? null, error.message);
    return (data ?? {}) as Record<string, unknown>;
  };
  const answers = await Promise.all(feed.organic.map((row) => rankWith(row, feed.inorganic)));
  const batchOf = (key: RecipeRow) => laneBatch(recipeRow(key, cfg));
  const organicLanes = feed.organic.map((key, i) => ({
    key,
    ids: ids(answers[i].ids),
    batch: splitBatch(batchOf(key), feed.organic.length),
  }));
  // `inorganic` is every place in Premier's order; `premier` its Pro and Max
  // ids. A SQL answer from before MESITA-5150 has only `premier`.
  const first = answers[0] ?? {};
  const inorganicLanes = [{ key: feed.inorganic, ids: ids(first.inorganic ?? first.premier), batch: batchOf(feed.inorganic) }];
  const premier = [...new Set(answers.flatMap((a) => ids(a.premier)))];
  const paid = new Set(premier);
  const woven = weaveLanes(organicLanes, inorganicLanes, mixFor(cfg).adEvery);
  return { answer: answers[0] ?? {}, organicLanes, premier, woven: { ...woven, adIds: woven.adIds.filter((id) => paid.has(id)) } };
}

/**
 * The Catalog pool (MESITA-2921, MESITA-3059, MESITA-4454): one SQL rank
 * per request, no row cap. For a mode, `catalog_rank_lanes` answers both
 * lane orders; `weaveLanes` weaves them by batch, one ad after every
 * `params.mix.adEvery` organic places; `shuffleWeaves` reshuffles every weave by the mode's
 * Temperature with the guest's `seed`, ad slots fixed and unseen places first (MESITA-5170). Only
 * the first weave's cards are read, scored here from the same point with
 * the mode's rows (ad slots with the Inorganic row). Home fills the rest
 * with `selectCatalogFill`. A failed
 * rank is pass 1, page 0.
 */
export async function selectCatalogPool<T extends PoolRow>(
  deps: RankedPoolDeps<T> & {
    /** `catalog_rank_lanes` (every mode). */
    rankLanes: CatalogRankRpc;
    /** `discovery_growth_bases`. Absent: card scores use the established base.
     *  The SQL rank still applies growth once the migration is deployed. */
    growthBases?: CatalogRankRpc;
    location: AreaLocation;
    /** The guest's mode (absent = popular). */
    mode?: RankMode;
    /** The shuffle's seed, uint32. */
    seed: number;
    /** Places this guest has been shown (a `seenV: 2` request, MESITA-5170):
     *  they go after unseen ones in the first-screen pool. */
    seen?: readonly string[];
  },
): Promise<CatalogPool> {
  const mode: RankMode = deps.mode ?? "popular";
  const mix = mixFor(deps.cfg);
  // The growth read and the SQL rank do not depend on each other.
  const [growth, { answer, organicLanes, premier, woven }] = await Promise.all([
    deps.growthBases
      ? fetchGrowthTerms(deps.growthBases, deps.cfg.general.requireActive === true, KNOWN_FAMILY_SLUGS)
      : Promise.resolve(undefined),
    weaveCatalog(deps.rankLanes, deps.cfg, deps.location, deps.families, mode),
  ]);
  let laneOf = woven.laneOf as Record<string, RecipeRow>;
  let adIds = woven.adIds;
  // Cut at the cap on a weave boundary first (MESITA-5170), then shuffle:
  // no weave is half-kept, whatever the seed.
  const ranked = woven.order.length;
  const capped = ranked > CATALOG_ORDER_CAP;
  const cut = cutAtWeave(woven.order, woven.weaves, CATALOG_ORDER_CAP);
  const weaves = cut.weaves;
  if (capped) {
    const keep = new Set(cut.order);
    adIds = adIds.filter((id) => keep.has(id));
    laneOf = Object.fromEntries(Object.entries(laneOf).filter(([id]) => keep.has(id)));
  }
  // The page is the first weave (MESITA-4517).
  const page = weaves[0] ?? 0;
  // A new feed on every reload (MESITA-5170): every weave reshuffled, ad
  // slots fixed, places this guest has not been shown first.
  const adSlot = new Set(Object.entries(laneOf).filter(([, row]) => isPremierRow(row)).map(([id]) => id));
  const order = shuffleWeaves({
    order: cut.order,
    weaves,
    adSlot,
    seen: new Set(deps.seen ?? []),
    poolWeaves: POOL_WEAVES[mode],
    // One Home list reads one Temperature (MESITA-6958): Nearby's.
    temperature: mix.temperature[HOME_SPLIT ? mode : "nearby"],
    seed: deps.seed,
  });
  const rankOf = new Map(woven.order.map((id, i) => [id, i + 1] as const));
  const preShuffle = Object.fromEntries(order.slice(0, page).map((id) => [id, rankOf.get(id) ?? 0]));
  const organicCount = organicLanes.reduce((n, l) => Math.max(n, l.ids.length), 0);
  const read = typeof answer.read === "number" ? answer.read : organicCount;
  const ads = new Set(adIds);
  const byLane: Record<string, number> = {};
  for (const k of Object.values(laneOf)) byLane[k] = (byLane[k] ?? 0) + 1;
  const lanes: CatalogLaneStats = {
    organic: organicCount,
    premier: premier.length,
    inorganicTotal: count(answer.inorganic_total),
    adsFirstPage: order.slice(0, page).filter((id) => ads.has(id)).length,
    byLane,
  };
  const kept = order.slice(0, page);
  const filled = await selectCatalogFill({ ...deps, mode, adIds, laneOf, ids: kept, growth });
  return {
    places: filled.places,
    summary: {
      read,
      ranked,
      returned: filled.places.length,
      surface: "catalog",
      halfKm: recipeFor(mode, "organic", deps.cfg).halfKm,
      placesShown: null,
      pageSize: page,
      ads: filled.places.filter((p) => p.ad === true).length,
      total: ranked,
      capped,
      chunks: filled.summary.chunks,
      missing: kept.length - filled.places.length,
    },
    order,
    adIds,
    preShuffle,
    lanes,
    laneOf,
    weaves,
  };
}

/**
 * A Catalog fill (MESITA-3057, Pato: "have all the ids … then populate with
 * data and the images"): the cards for ids Home already holds from a rank
 * answer's `order`, read through the same gates and scored from the same
 * point with the same mode's rows, so each card carries the rank's `area`
 * and `distance_km`; an id in `adIds` is scored with the Inorganic row and
 * marked `ad` (M-c). A fill never adds or removes an ad (M6). Rows a gate
 * now closes (inactive, family) drop out; the rest come back in the asked
 * order. No pass 1: nothing is ranked again.
 */
export async function selectCatalogFill<T extends PoolRow>(
  deps: RankedPoolDeps<T> & {
    location: AreaLocation;
    ids: readonly string[];
    /** `map` for a picked city's list (MESITA-6912). */
    mode?: RankMode | "map";
    adIds?: readonly string[];
    /** id → its woven lane (MESITA-4517). */
    laneOf?: Readonly<Record<string, RecipeRow>>;
    growth?: ReadonlyMap<string, GrowthTerm>;
  },
): Promise<{ places: AreaPoolPlace[]; summary: { asked: number; returned: number; chunks: number; ads: number } }> {
  // The scorer reads the cards themselves, so the card read adds Visiting
  // hours (a scoring column the card does not carry) and drops it after.
  const withVisiting = !/\bvisiting_hours\b/.test(deps.cardColumns);
  // Page 1's rank passes its growth terms; a later page fetches them here,
  // beside the card read, so every card scores on the same terms.
  const [cards, growth] = await Promise.all([
    cardsForIds(
      deps.read,
      deps.cfg,
      { families: deps.families },
      withVisiting ? `${deps.cardColumns}, visiting_hours` : deps.cardColumns,
      deps.ids,
    ),
    deps.growth !== undefined || !deps.growthBases
      ? Promise.resolve(deps.growth)
      : fetchGrowthTerms(deps.growthBases, deps.cfg.general.requireActive === true, KNOWN_FAMILY_SLUGS),
  ]);
  const asked = new Set(deps.ids);
  const scored = await selectAreaPool({
    surface: "catalog",
    location: deps.location,
    families: deps.families,
    mesitaRows: deps.wire(cards.rows),
    cfg: deps.cfg,
    mode: deps.mode,
    adIds: (deps.adIds ?? []).filter((id) => asked.has(id)),
    laneOf: deps.laneOf,
    growth,
  });
  const byId = new Map(scored.places.map((p) => [p.id, p]));
  const places = deps.ids.flatMap((id) => {
    const p = byId.get(id);
    if (!p) return [];
    if (!withVisiting) return [p];
    const { visiting_hours: _v, ...card } = p as AreaPoolPlace & { visiting_hours?: unknown };
    return [card as AreaPoolPlace];
  });
  return {
    places,
    summary: {
      asked: deps.ids.length,
      returned: places.length,
      chunks: cards.chunks,
      ads: places.filter((p) => p.ad === true).length,
    },
  };
}

/**
 * A PICKED CITY'S HOME LIST (Pato, 2026-12-14, MESITA-6912: "a city is not a
 * point"): the Map's rank over the city's circle, paged like Home. One
 * `map_rank_lanes` call (the Map's SQL, no new backend) ranks every gated
 * place within `radiusKm` of the city's centre in the Map and City lanes
 * (`map`, `mapPremier`, no Proximity); `weaveMap` weaves them as the Map
 * does; the order is cut at CATALOG_ORDER_CAP on a weave boundary and NOT
 * shuffled (the Map has no Temperature). The first weave's cards come back
 * scored with no point, so no card carries a distance from the city's
 * centre; Home fills the rest with `selectCatalogFill` and mode `map`.
 */
export async function selectCityPool<T extends PoolRow>(
  deps: RankedPoolDeps<T> & {
    /** `map_rank_lanes`. */
    rankMap: CatalogRankRpc;
    center: LatLng;
    radiusKm: number;
  },
): Promise<CatalogPool> {
  const [growth, answer] = await Promise.all([
    deps.growthBases
      ? fetchGrowthTerms(deps.growthBases, deps.cfg.general.requireActive === true, KNOWN_FAMILY_SLUGS)
      : Promise.resolve(undefined),
    (async () => {
      const args = { ...mapRankLanesArgs(deps.cfg, deps.center, deps.radiusKm, deps.families), p_limit: CATALOG_ORDER_CAP };
      const { data, error } = await deps.rankMap(args);
      if (error) throw new CatalogReadError(1, 0, error.code ?? null, error.message);
      return (data ?? {}) as Record<string, unknown>;
    })(),
  ]);
  const premier = ids(answer.premier);
  const paid = new Set(premier);
  const organicIds = ids(answer.ids);
  const woven = weaveMap(organicIds, ids(answer.inorganic), deps.cfg);
  const ranked = woven.order.length;
  const capped = ranked > CATALOG_ORDER_CAP;
  const cut = cutAtWeave(woven.order, woven.weaves, CATALOG_ORDER_CAP);
  const keep = new Set(cut.order);
  const adIds = woven.adIds.filter((id) => paid.has(id) && keep.has(id));
  const laneOf = Object.fromEntries(
    Object.entries(woven.laneOf).filter(([id]) => keep.has(id)),
  ) as Record<string, RecipeRow>;
  const weaves = cut.weaves;
  const order = cut.order;
  const page = weaves[0] ?? 0;
  const kept = order.slice(0, page);
  const ads = new Set(adIds);
  const byLane: Record<string, number> = {};
  for (const k of Object.values(laneOf)) byLane[k] = (byLane[k] ?? 0) + 1;
  const filled = await selectCatalogFill({
    ...deps,
    location: { kind: "none" },
    mode: "map",
    adIds,
    laneOf,
    ids: kept,
    growth,
  });
  return {
    places: filled.places,
    summary: {
      read: typeof answer.read === "number" ? answer.read : organicIds.length,
      ranked,
      returned: filled.places.length,
      surface: "catalog",
      halfKm: null,
      placesShown: null,
      pageSize: page,
      ads: filled.places.filter((p) => p.ad === true).length,
      total: ranked,
      capped,
      chunks: filled.summary.chunks,
      missing: kept.length - filled.places.length,
    },
    order,
    adIds,
    preShuffle: Object.fromEntries(kept.map((id, i) => [id, i + 1])),
    lanes: {
      organic: organicIds.length,
      premier: premier.length,
      inorganicTotal: count(answer.inorganic_total),
      adsFirstPage: kept.filter((id) => ads.has(id)).length,
      byLane,
    },
    laneOf,
    weaves,
  };
}

/** What the Map's log line reads of its pool (MESITA-6206). `read` is the
 *  rows `map_rank_lanes` read in the box before the Family and Radius gates,
 *  `ranked` and `total` the places past them, `returned` the places emitted
 *  after the card read. */
export type MapPoolSummary = AreaPoolSummary & {
  total: number;
  /** Card reads. */
  chunks: number;
  /** Kept ids the card read did not return (no backfill from below the cut). */
  missing: number;
};

/** How deep each lane of `map_rank_lanes` answers: past the dots, twice
 *  over plus a batch, because the weave skips one id already placed for at
 *  most every id it places and claims a whole batch at a time. Within this
 *  depth the woven order's first `map.dotsShown` ids are the ones the full
 *  lanes would give. */
export function mapRankLimit(map: { placesShown?: number; dotsShown?: number }): number {
  const shown = map.placesShown ?? AREA_PLACES_SHOWN_FALLBACK;
  const dots = typeof map.dotsShown === "number" && Number.isFinite(map.dotsShown) ? map.dotsShown : 0;
  return 2 * Math.max(0, shown, dots) + LANE_BATCH_MAX;
}

/** `map_rank_lanes`' arguments (MESITA-6206): the cross, the screen radius
 *  and its box (`nearbyBbox`, the same rectangle the card read uses), the
 *  gates, the Map's two recipe rows with no Proximity plus the Premier
 *  factors, and how deep each lane answers. */
export function mapRankLanesArgs(
  cfg: Pick<DiscoveryConfig, "general" | "map" | "params">,
  center: LatLng,
  radiusKm: number,
  families: readonly string[],
) {
  const box = nearbyBbox(center.lat, center.lng, radiusKm);
  return {
    p_lat: center.lat,
    p_lng: center.lng,
    p_radius_km: radiusKm,
    p_south: box.south,
    p_north: box.north,
    p_west: box.west,
    p_east: box.east,
    p_families: [...families],
    p_known_families: [...KNOWN_FAMILY_SLUGS],
    p_require_active: cfg.general.requireActive === true,
    p_config: {
      organic: laneConfig(recipeFor("map", "organic", cfg)),
      ad: laneConfig(recipeFor("map", "inorganic", cfg)),
      ...premierFactors(cfg),
    },
    p_limit: mapRankLimit(cfg.map),
  };
}

/**
 * The Map pool (MESITA-2950, ranked in SQL since MESITA-6206): one
 * `map_rank_lanes` call ranks every gated place in the screen's box (the
 * Radius gate drops the box's corners) in the Map's two lanes; `weaveMap`
 * weaves them; the top `map.placesShown` (ad pins count) get their cards,
 * read and scored here for their `area` breakdown; the next ones up to
 * `map.dotsShown` are dots. A failed rank is pass 1, page 0.
 */
export async function selectMapPool<T extends PoolRow>(
  deps: RankedPoolDeps<T> & {
    /** `map_rank_lanes`. */
    rankMap: CatalogRankRpc;
    center: LatLng;
    radiusKm: number;
  },
): Promise<{ places: AreaPoolPlace[]; summary: MapPoolSummary; dots: MapDot[] }> {
  const location: AreaLocation = { kind: "point", anchor: deps.center, radiusKm: deps.radiusKm };
  // The growth terms only score the kept cards; they do not wait on the rank.
  const [growth, answer] = await Promise.all([
    deps.growthBases
      ? fetchGrowthTerms(deps.growthBases, deps.cfg.general.requireActive === true, KNOWN_FAMILY_SLUGS)
      : Promise.resolve(undefined),
    (async () => {
      const { data, error } = await deps.rankMap(mapRankLanesArgs(deps.cfg, deps.center, deps.radiusKm, deps.families));
      if (error) throw new CatalogReadError(1, 0, error.code ?? null, error.message);
      return (data ?? {}) as Record<string, unknown>;
    })(),
  ]);
  const premier = new Set(ids(answer.premier));
  const woven = weaveMap(ids(answer.ids), ids(answer.inorganic), deps.cfg);
  const adSlots = new Set(woven.adIds);
  const shown = Math.max(0, deps.cfg.map.placesShown ?? AREA_PLACES_SHOWN_FALLBACK);
  const keptIds = woven.order.slice(0, shown);
  const points = answer.points && typeof answer.points === "object"
    ? answer.points as Record<string, unknown>
    : {};
  const dots = mapDots(woven.order, shown, deps.cfg.map.dotsShown, (id) => {
    const at = points[id];
    return Array.isArray(at) ? { lat: at[0], lng: at[1], premier: premier.has(id) } : null;
  });
  // The scorer reads Visiting hours, which the card does not carry: read it
  // with the card and drop it after, as a Catalog fill does.
  const withVisiting = !/\bvisiting_hours\b/.test(deps.cardColumns);
  const cards = await cardsForIds(
    deps.read,
    deps.cfg,
    { families: deps.families, center: deps.center, radiusKm: deps.radiusKm },
    withVisiting ? `${deps.cardColumns}, visiting_hours` : deps.cardColumns,
    keptIds,
  );
  const byId = new Map(deps.wire(cards.rows).map((r) => [String(r.id), r]));
  const organicRecipe = recipeFor("map", "organic", deps.cfg);
  const adRecipe = recipeFor("map", "inorganic", deps.cfg);
  const places: AreaPoolPlace[] = [];
  for (const id of keptIds) {
    const card = byId.get(id);
    if (!card) continue;
    const inSlot = adSlots.has(id);
    const recipe = inSlot ? adRecipe : organicRecipe;
    const candidate = mesitaCandidate(card);
    const { distanceKm: km, ...diagnostics } = areaScore(candidate, {
      location,
      families: deps.families,
      recipe,
      ties: "id",
      growth,
      growthWeightCap: mixFor(deps.cfg).growthWeightCap,
      premierMultiplier: mixFor(deps.cfg).premierMultiplier,
    });
    const { visiting_hours: _v, ...rest } = card as T & { visiting_hours?: unknown };
    places.push({
      ...(withVisiting ? rest : card),
      distance_km: roundedKm(location, card.lat, card.lng),
      // Only a Pro or Max place in an ad slot wears the blue seal (MESITA-5150).
      ...(inSlot && isPaid(candidate) ? { ad: true } : {}),
      area: { ...diagnostics, distanceKm: km === null ? null : Math.round(km * 100) / 100, halfKm: recipe.halfKm },
    } as AreaPoolPlace);
  }
  const ranked = count(answer.ranked);
  return {
    places,
    summary: {
      read: count(answer.read),
      ranked,
      returned: places.length,
      surface: "map",
      halfKm: organicRecipe.halfKm,
      placesShown: shown,
      pageSize: null,
      ads: places.filter((p) => p.ad === true).length,
      total: ranked,
      chunks: cards.chunks,
      missing: keptIds.length - places.length,
    },
    dots,
  };
}

// ── Chat's Mesita read (MESITA-2339) ────────────────────────────────────

export type MesitaOpts = {
  /** The anchor, or null (no radius, Popularity alone orders). */
  center: LatLng | null;
  radiusKm: number;
  /** The Family gate's requested families; empty or absent = every family. */
  families?: readonly string[];
  params: SignalParams;
  limit?: number;
  growth?: ReadonlyMap<string, GrowthTerm>;
};

/** Ready Mesita rows ranked by Home Nearby Organic (M-f, MESITA-4454,
 *  MESITA-5030: no Inorganic lane, no ads, no shuffle), inside the radius. */
export function rankMesitaPlaces<T extends Record<string, unknown>>(
  rows: readonly T[],
  opts: MesitaOpts,
): Array<T & { distance_km: number | null }> {
  const location: AreaLocation = opts.center
    ? { kind: "point", anchor: opts.center, radiusKm: opts.radiusKm }
    : { kind: "none" };
  const ranked = rankArea(
    rows,
    mesitaCandidate,
    {
      location,
      families: opts.families ?? [],
      // Chat ranks with Nearby, the row Family read (MESITA-5181).
      recipe: recipeFor("nearby", "organic", { params: opts.params }),
      growth: opts.growth,
      growthWeightCap: mixFor({ params: opts.params }).growthWeightCap,
      premierMultiplier: mixFor({ params: opts.params }).premierMultiplier,
    },
  );
  const out = ranked.map(({ item }) => ({
    ...item,
    distance_km: roundedKm(location, item.lat, item.lng),
  }));
  return opts.limit === undefined ? out : out.slice(0, opts.limit);
}

/** What a non-view caller needs of a Mesita place, About included. */
const AREA_MESITA_COLUMNS =
  "id, slug, name, address, lat, lng, family_keys, google_stars_overall, google_review_count, foursquare_popularity, description, enriched_at, content_state, boost_tier, hours, timezone, visiting_hours";
/** The pages a non-view caller walks before it ranks: the whole box, as the
 *  Map's walk does, not the lowest ids. */
const AREA_MESITA_PAGES_MAX = CATALOG_SCAN_PAGES_MAX;

/**
 * Ready Mesita places for a caller that is not a view — the Chat Agent
 * (MESITA-2339). The same pool query (gates pushed down), boxed to
 * `NO_SCREEN_RADIUS_KM` around the guest's location when there is one, and the
 * Catalog's score (MESITA-2909), Premier factor included. Every ready place
 * since MESITA-2925 (Selected only before it). No Google call. Null on error.
 */
export async function areaMesitaPlaces(
  admin: SupabaseClient,
  cfg: Pick<DiscoveryConfig, "general" | "map" | "params">,
  opts: { center: LatLng | null; families: readonly string[]; limit: number },
): Promise<Array<Record<string, unknown> & { distance_km: number | null }> | null> {
  // Every gated place in the box, walked by id (a capped slice would rank
  // only the lowest ids), then ranked; the growth read runs beside the walk.
  const growthPromise = fetchGrowthTerms(
    (args) => admin.rpc("discovery_growth_bases", args),
    cfg.general.requireActive === true,
    KNOWN_FAMILY_SLUGS,
  );
  const rows: Record<string, unknown>[] = [];
  let last: string | null = null;
  for (let page = 0; page < AREA_MESITA_PAGES_MAX; page++) {
    let q = mesitaPoolQuery(
      readPlaces(admin, AREA_MESITA_COLUMNS)
        .eq("state", "active") as unknown as PoolBuilder,
      cfg,
      { center: opts.center, radiusKm: NO_SCREEN_RADIUS_KM, families: opts.families },
    );
    if (last !== null) q = q.gt("id", last);
    const { data, error } = await q.limit(CATALOG_SCAN_PAGE);
    if (error) {
      console.error("[area-pipeline] mesita:", error.message);
      return null;
    }
    const batch = (data ?? []) as Record<string, unknown>[];
    if (batch.length === 0) break;
    rows.push(...batch);
    last = String(batch[batch.length - 1].id);
  }
  const growth = await growthPromise;
  return rankMesitaPlaces(rows, {
    center: opts.center,
    radiusKm: NO_SCREEN_RADIUS_KM,
    families: opts.families,
    params: cfg.params,
    limit: opts.limit,
    growth,
  });
}

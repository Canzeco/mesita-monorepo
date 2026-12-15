// THE MAP AND CATALOG PIPELINES (Area, MESITA-2302; one pool, MESITA-2379;
// Mesita's places only, MESITA-2872; two pipelines, MESITA-2909). Neither
// calls Google: Mesita's places are the one source.
//
//   Map (the Search tab)   (point, screen radius)
//     `map_rank_lanes` ranks every ready Mesita place in the circle's box in
//     SQL (MESITA-6206) → gates → the
//     Map feed's Popular and Premier lanes with no
//     Proximity (every place in both, MESITA-5150; distance is the screen,
//     never the score, MESITA-5162), woven by their batches like Home's
//     (`weaveLanes`, `FEEDS.map`) → the top `map.placesShown` (ad pins
//     count), then their cards
//     (MESITA-2950); the places after them up to `map.dotsShown` in all come
//     back as bare dots (MESITA-3980)
//   Catalog (Home)         (point or nothing, NO radius)
//     `catalog_rank_lanes` ranks each organic lane with Premier in SQL for
//     the guest's feed (Home Nearby · Home Popular, MESITA-5181);
//     `weaveLanes` weaves them, every weave
//     is shuffled by the mode's Temperature with ad slots fixed, places the
//     guest has not been shown first (`shuffleWeaves`, MESITA-5170), and only
//     the first weave's cards are read; the client pages the rest by id. The
//     server stores no order: a reload is a new seed
//
// DISCOVERY RANKING v2 (MESITA-4454, MESITA-5030): every score is one formula
// with a recipe row per lane (`recipeFor`, discovery-recipes.ts):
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
// (MESITA-2925).
//
// The file holds the Map and the shared pool (`selectAreaPool`, `weaveMap`);
// its siblings (MESITA-7031): `area-pool-shape.ts` (a row as a candidate, the
// pool's place and summary), `area-read.ts` (the pool query and the card read),
// `rank-lanes-sql.ts` (the SQL ranks' arguments), `catalog-pool.ts` (Home's
// rank, a picked city, the fill) and `area-chat.ts` (Chat's read).

import { haversineKm, nearbyBbox } from "../core/geo.ts";
import {
  type AreaBounds,
  type AreaCandidate,
  areaScore,
  type AreaContext,
  type AreaLocation,
  insideBounds,
  type LatLng,
  rankArea,
} from "./area-score.ts";
import { type RankMode, weaveLanes } from "./pipeline-signals-weave.ts";
import { FEEDS } from "./discovery-feeds.ts";
import type { DiscoveryConfig } from "./discovery-config.ts";
import {
  isPremierRow,
  LANE_BATCH_MAX,
  laneBatch,
  mixFor,
  recipeFor,
  recipeRow,
  type RecipeRow,
} from "./discovery-recipes.ts";
import { fetchGrowthTerms, type GrowthTerm } from "./review-growth.ts";
import { finiteOrNull } from "../core/input.ts";
import {
  type AreaPoolPlace,
  type AreaPoolSummary,
  type AreaSurface,
  mesitaCandidate,
  type PoolRow,
  roundedKm,
} from "./area-pool-shape.ts";
import { type CatalogRankRpc, CatalogReadError, cardsForIds, KNOWN_FAMILY_SLUGS, type RankedPoolDeps } from "./area-read.ts";
import { count, ids, laneConfig, premierFactors } from "./rank-lanes-sql.ts";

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
 *  radius"), with no ceiling. */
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

/** A Premier place (tier 1, or 2 for old Max days): the only kind that wears
 *  the blue seal in an ad slot (MESITA-5150). */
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

/** What the Map's log line reads of its pool (MESITA-6206). `read` is the
 *  rows `map_rank_lanes` read in the box before the Family and Radius gates,
 *  `ranked` and `total` the places past them, `returned` the places emitted
 *  after the card read. */
type MapPoolSummary = AreaPoolSummary & {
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
 * The Map pool (MESITA-2950, ranked in SQL by MESITA-6206): one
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
      // Only a Premier place in an ad slot wears the blue seal (MESITA-5150).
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

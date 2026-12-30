// THE MAP AND CATALOG PIPELINES (Area, MESITA-2302; one pool, MESITA-2379;
// Mesita's places only, MESITA-2872; two pipelines, MESITA-2909). Neither
// calls Google: Mesita's places are the one source.
//
//   Map (the Search tab)   (point, screen radius)
//     `map_rank_lanes` ranks every ready Mesita place in the circle's box in
//     SQL (MESITA-6206) with the Map row → the top `map.placesShown` get their
//     cards (MESITA-2950); the places after them up to `map.dotsShown` in all
//     come back as bare dots (MESITA-3980)
//   Catalog (Home)         (point or nothing, NO radius)
//     `catalog_rank_lanes` ranks every place with the Proximity row; only the
//     first page's cards are read and the client pages the rest by id. A
//     picked city is the Map's SQL over the city's circle, with the City row.
//     The server stores no order: a reload is a new seed
//
// ONE ROW PER FEED (MESITA-7432): the score's numbers, the Premier slots, the
// shuffle and the page size are the feed's row of `params.feeds`
// (discovery-feed-params.ts), and `orderFeed` (feed-order.ts) is the one order.
// Gates: Family, Radius (the Map) and the operational ones the read applies
// (active, ready); no minimum of any kind.
//
// Nothing here writes a row.
//
// Chat (MESITA-2339) does not use the pool: `areaMesitaPlaces` reads every
// ready Mesita place inside `NO_SCREEN_RADIUS_KM`, ranked with the Catalog score
// (MESITA-2925).
//
// The file holds the Map and the shared pool (`selectAreaPool`);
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
import { daySeed, orderFeed } from "./feed-order.ts";
import type { FeedKey } from "./discovery-feeds.ts";
import type { DiscoveryConfig } from "./discovery-config.ts";
import { FEED_BOUNDS, feedRecipe, feedRow, type FeedLane, premierLane } from "./discovery-feed-params.ts";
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
import { count, feedConfig, ids } from "./rank-lanes-sql.ts";
import { KIND_RANK_LIMIT, type MapKind, matchesKind } from "./map-kind.ts";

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
const SCREEN_RING_INSET = 0.9;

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
  /** The feed whose row scores the Catalog's cards: `proximity` (absent) or
   *  `city`. The Map always reads `map`. */
  feed?: FeedKey;
  /** A Catalog fill's Premier-slot ids (M-c): scored × Premier, marked `ad`. */
  adIds?: readonly string[];
  /** id → the feed and slot it came from; carried on the card as `lane`. */
  laneOf?: Readonly<Record<string, FeedLane>>;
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

/** A Premier place (tier 1, or 2 for old Max days): the only kind that wears
 *  the blue seal in an ad slot (MESITA-5150). */
const isPaid = (c: AreaCandidate) => c.premierTier === 1 || c.premierTier === 2;

type Lane<T> = {
  item: { candidate: AreaCandidate; place: T & { distance_km: number | null } };
  area: ReturnType<typeof rankArea>[number]["area"];
  ad: boolean;
  /** A Catalog card's named lane. */
  lane?: FeedLane;
};

/**
 * The Map or Catalog pool: the caller's Mesita read gated, scored and ranked,
 * every place carrying its `area` breakdown. The Map orders its places as
 * `selectMapPool` does and keeps the top `map.placesShown`, Premier slots
 * included; ties by id. The Catalog (a fill, and tests) scores every place
 * with its feed's row, a Premier slot's place × Premier, best first.
 */
export function selectAreaPool<T extends PoolRow>(
  deps: AreaPoolDeps<T>,
): Promise<{ places: AreaPoolPlace[]; summary: AreaPoolSummary; dots: MapDot[] }> {
  const catalog = deps.surface === "catalog";
  const feed: FeedKey = catalog ? deps.feed ?? "proximity" : "map";
  const row = feedRow(feed, deps.cfg);
  const ctx = (slot: "regular" | "premier"): AreaContext => ({
    location: deps.location,
    families: deps.families,
    recipe: feedRecipe(feed, slot, deps.cfg),
    ties: catalog ? "distance" : "id",
    growth: deps.growth,
    premierMultiplier: row.premier,
  });
  const items = deps.mesitaRows.map((r) => ({
    candidate: mesitaCandidate(r),
    place: { ...r, distance_km: roundedKm(deps.location, r.lat, r.lng) },
  }));
  const regular = rankArea(items, (item) => item.candidate, ctx("regular"));
  let lanes: Lane<T>[];
  if (catalog) {
    const ads = new Set(deps.adIds ?? []);
    const laneOf = deps.laneOf ?? {};
    const inSlot = (id: string) => ads.has(id) || laneOf[id] === premierLane(feed);
    const slotted = new Map(
      rankArea(items.filter((i) => inSlot(i.candidate.id)), (item) => item.candidate, ctx("premier"))
        .map((r) => [r.item.candidate.id, r.area] as const),
    );
    lanes = regular.map((r) => {
      const id = r.item.candidate.id;
      return {
        item: r.item,
        area: slotted.get(id) ?? r.area,
        ad: ads.has(id) && isPaid(r.item.candidate),
        lane: laneOf[id],
      };
    });
  } else {
    const slotted = rankArea(items, (item) => item.candidate, ctx("premier"));
    const areas = new Map(regular.map((r) => [r.item.candidate.id, r] as const));
    const slotAreas = new Map(slotted.map((r) => [r.item.candidate.id, r] as const));
    const merged = orderFeed({
      feed,
      row,
      regular: [...areas.keys()],
      slotted: [...slotAreas.keys()],
      premier: new Set(items.filter((i) => isPaid(i.candidate)).map((i) => i.candidate.id)),
      seed: daySeed(feed),
    });
    const slots = new Set(merged.adIds);
    lanes = merged.order.flatMap((id) => {
      const r = (slots.has(id) ? slotAreas : areas).get(id);
      return r ? [{ ...r, ad: slots.has(id) }] : [];
    });
  }
  const shown = deps.cfg.map.placesShown ?? AREA_PLACES_SHOWN_FALLBACK;
  const kept = catalog ? lanes : lanes.slice(0, Math.max(0, shown));
  const halfKm = feedRecipe(feed, "regular", deps.cfg).halfKm;
  const places = kept.map(({ item, area, ad, lane }) => {
    const { distanceKm: km, ...diagnostics } = area;
    // The score tag prints it beside Proximity (MESITA-2830).
    const distanceKm = km === null ? null : Math.round(km * 100) / 100;
    return {
      ...item.place,
      ...(ad ? { ad: true } : {}),
      ...(catalog && lane ? { lane } : {}),
      area: { ...diagnostics, distanceKm, halfKm },
    } as AreaPoolPlace;
  });
  const summary: AreaPoolSummary = {
    read: deps.mesitaRows.length,
    ranked: regular.length,
    returned: places.length,
    surface: deps.surface,
    halfKm,
    placesShown: catalog ? null : shown,
    pageSize: null,
    ads: places.filter((p) => p.ad === true).length,
  };
  const laneById = new Map(lanes.map((l) => [l.item.candidate.id, l.item] as const));
  const dots = catalog ? [] : mapDots(lanes.map((l) => l.item.candidate.id), shown, deps.cfg.map.dotsShown, (id) => {
    const item = laneById.get(id);
    return item ? { lat: item.place.lat, lng: item.place.lng, premier: isPaid(item.candidate) } : null;
  });
  return Promise.resolve({ places, summary, dots });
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

/** How deep `map_rank_lanes` answers each of its two orders: twice past the
 *  dots, because the order skips at most one id already placed for every id it
 *  places. Plus one page, so the shuffle's last page is whole. */
export function mapRankLimit(map: { placesShown?: number; dotsShown?: number }): number {
  const shown = map.placesShown ?? AREA_PLACES_SHOWN_FALLBACK;
  const dots = typeof map.dotsShown === "number" && Number.isFinite(map.dotsShown) ? map.dotsShown : 0;
  return 2 * (Math.max(0, shown, dots) + FEED_BOUNDS.batch.max);
}

/** `map_rank_lanes`' arguments (MESITA-6206): the centre, the radius and its
 *  box (`nearbyBbox`, the same rectangle the card read uses), the gates, the
 *  feed's row, and how deep each order answers. */
export function mapRankLanesArgs(
  cfg: Pick<DiscoveryConfig, "general" | "map" | "params">,
  center: LatLng,
  radiusKm: number,
  families: readonly string[],
  feed: "map" | "city" = "map",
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
    p_config: feedConfig(feed, cfg),
    p_limit: mapRankLimit(cfg.map),
  };
}

/**
 * The Map pool (MESITA-2950, ranked in SQL by MESITA-6206): one
 * `map_rank_lanes` call ranks every gated place in the screen's box (the
 * Radius gate drops the box's corners) with the Map row; `orderFeed` puts the
 * Premier slots in; the top `map.placesShown` (slots count) get their cards,
 * read and scored here for their `area` breakdown; the next ones up to
 * `map.dotsShown` are dots. A failed rank is pass 1, page 0.
 */
export async function selectMapPool<T extends PoolRow>(
  deps: RankedPoolDeps<T> & {
    /** `map_rank_lanes`. */
    rankMap: CatalogRankRpc;
    center: LatLng;
    radiusKm: number;
    /** The Guide's quick filter (MESITA-8161), and every Partner's id. */
    only?: { kind: MapKind; partners: ReadonlySet<string> } | null;
  },
): Promise<{ places: AreaPoolPlace[]; summary: MapPoolSummary; dots: MapDot[] }> {
  const location: AreaLocation = { kind: "point", anchor: deps.center, radiusKm: deps.radiusKm };
  // The growth terms only score the kept cards; they do not wait on the rank.
  const [growth, answer] = await Promise.all([
    deps.growthBases
      ? fetchGrowthTerms(deps.growthBases, deps.cfg.general.requireActive === true, KNOWN_FAMILY_SLUGS)
      : Promise.resolve(undefined),
    (async () => {
      const args = mapRankLanesArgs(deps.cfg, deps.center, deps.radiusKm, deps.families);
      const { data, error } = await deps.rankMap(deps.only ? { ...args, p_limit: KIND_RANK_LIMIT } : args);
      if (error) throw new CatalogReadError(1, 0, error.code ?? null, error.message);
      return (data ?? {}) as Record<string, unknown>;
    })(),
  ]);
  const premier = new Set(ids(answer.premier));
  const only = deps.only;
  const wanted = (list: string[]) =>
    only
      ? list.filter((id) => matchesKind(only.kind, { premier: premier.has(id), partner: only.partners.has(id) }))
      : list;
  const row = feedRow("map", deps.cfg);
  // The phone sends no seed: the day's, so a pan never reshuffles the pins.
  const woven = orderFeed({
    feed: "map",
    row,
    regular: wanted(ids(answer.ids)),
    slotted: wanted(ids(answer.inorganic)),
    premier,
    seed: daySeed("map"),
  });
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
  const places: AreaPoolPlace[] = [];
  for (const id of keptIds) {
    const card = byId.get(id);
    if (!card) continue;
    const inSlot = adSlots.has(id);
    const recipe = feedRecipe("map", inSlot ? "premier" : "regular", deps.cfg);
    const candidate = mesitaCandidate(card);
    const { distanceKm: km, ...diagnostics } = areaScore(candidate, {
      location,
      families: deps.families,
      recipe,
      ties: "id",
      growth,
      premierMultiplier: row.premier,
    });
    const { visiting_hours: _v, ...rest } = card as T & { visiting_hours?: unknown };
    places.push({
      ...(withVisiting ? rest : card),
      distance_km: roundedKm(location, card.lat, card.lng),
      // Only a Premier place in a Premier slot wears the blue seal.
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
      halfKm: feedRecipe("map", "regular", deps.cfg).halfKm,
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

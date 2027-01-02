// THE CATALOG POOL (split from area-pipeline.ts, MESITA-7031): Home's rank,
// woven and shuffled (`selectCatalogPool`), a picked city's list
// (`selectCityPool`) and the card fill by id (`selectCatalogFill`).

import type { AreaLocation, LatLng } from "./area-score.ts";
import { orderFeed } from "./feed-order.ts";
import type { FeedKey } from "./discovery-feeds.ts";
import { feedRecipe, feedRow, type FeedLane } from "./discovery-feed-params.ts";
import { fetchGrowthTerms, type GrowthTerm } from "./review-growth.ts";
import type { AreaPoolPlace, AreaPoolSummary, PoolRow } from "./area-pool-shape.ts";
import { type CatalogRankRpc, CatalogReadError, cardsForIds, KNOWN_FAMILY_SLUGS, type RankedPoolDeps } from "./area-read.ts";
import { catalogRankLanesArgs, ids } from "./rank-lanes-sql.ts";
import { mapRankLanesArgs, selectAreaPool } from "./area-pipeline.ts";
import { KIND_RANK_LIMIT, type MapKind, matchesKind } from "./map-kind.ts";

type CatalogRankSummary = AreaPoolSummary & {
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

/** What the rank held: the log line's numbers. */
type CatalogLaneStats = {
  /** Places ranked. */
  organic: number;
  /** Premier places among them. */
  premier: number;
  /** Premier slots filled on the first page. */
  adsFirstPage: number;
  /** Places per lane (`FeedLane`). */
  byLane: Record<string, number>;
};

type CatalogPool = {
  places: AreaPoolPlace[];
  summary: CatalogRankSummary;
  /** Ranked ids (MESITA-3057): slots in, pages shuffled (`orderFeed`), at
   *  most CATALOG_ORDER_CAP, cut on a page boundary. Home fills cards by id. */
  order: string[];
  /** The Premier places in Premier slots, across the whole `order`: the ones
   *  that wear the blue seal. */
  adIds: string[];
  /** id → its 1-based rank before the shuffle, for the first page (M-c). */
  preShuffle: Record<string, number>;
  lanes: CatalogLaneStats;
  /** id → the feed and slot it came from. */
  laneOf: Record<string, FeedLane>;
  /** Each page's length: the first is the first screen. */
  weaves: number[];
};

/** Home follows `order` by id. Past this the answer stops and `summary.capped`
 *  says so (MESITA-4462); the catalog itself is not cut. */
export const CATALOG_ORDER_CAP = 1000;

type PoolDeps<T extends PoolRow> = RankedPoolDeps<T> & {
  /** `discovery_growth_bases`. Absent: card scores use the established base. */
  growthBases?: CatalogRankRpc;
  /** The guest's filter (MESITA-8271) and every Partner's id, as the Map's. */
  only?: { kind: MapKind; partners: ReadonlySet<string> } | null;
};

/** One SQL rank and the growth terms, read together; a failed rank is pass 1,
 *  page 0. */
async function rankAndGrowth<T extends PoolRow>(deps: PoolDeps<T>, rank: CatalogRankRpc, args: Parameters<CatalogRankRpc>[0]) {
  const [growth, { data, error }] = await Promise.all([
    deps.growthBases
      ? fetchGrowthTerms(deps.growthBases, deps.cfg.general.requireActive === true, KNOWN_FAMILY_SLUGS)
      : Promise.resolve(undefined),
    rank(args),
  ]);
  if (error) throw new CatalogReadError(1, 0, error.code ?? null, error.message);
  return { growth, answer: (data ?? {}) as Record<string, unknown> };
}

/** The ranked answer as Home's list: ordered by the feed's row, with the first
 *  page's cards. Home fills the rest by id (`selectCatalogFill`). */
async function poolOf<T extends PoolRow>(
  deps: PoolDeps<T> & { location: AreaLocation },
  feed: FeedKey,
  { growth, answer }: Awaited<ReturnType<typeof rankAndGrowth>>,
  seed: number,
  seen?: readonly string[],
): Promise<CatalogPool> {
  const premier = new Set(ids(answer.premier));
  const only = deps.only;
  // Over the ranked ids, before the cut, so a Partner far down still shows.
  const wanted = (list: string[]) =>
    only
      ? list.filter((id) => matchesKind(only.kind, { premier: premier.has(id), partner: only.partners.has(id) }))
      : list;
  const regular = wanted(ids(answer.ids));
  const { order, adIds, laneOf, weaves, rankOf, ranked, capped } = orderFeed({
    feed,
    row: feedRow(feed, deps.cfg),
    regular,
    slotted: wanted(ids(answer.inorganic)),
    premier,
    seed,
    seen: new Set(seen ?? []),
    cap: CATALOG_ORDER_CAP,
  });
  const page = weaves[0] ?? 0;
  const kept = order.slice(0, page);
  const ads = new Set(adIds);
  const byLane: Record<string, number> = {};
  for (const k of Object.values(laneOf)) byLane[k] = (byLane[k] ?? 0) + 1;
  const filled = await selectCatalogFill({ ...deps, feed, adIds, laneOf, ids: kept, growth });
  return {
    places: filled.places,
    summary: {
      read: typeof answer.read === "number" ? answer.read : regular.length,
      ranked,
      returned: filled.places.length,
      surface: "catalog",
      halfKm: feedRecipe(feed, "regular", deps.cfg).halfKm,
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
    preShuffle: Object.fromEntries(kept.map((id) => [id, rankOf.get(id) ?? 0])),
    lanes: {
      organic: regular.length,
      premier: premier.size,
      adsFirstPage: kept.filter((id) => ads.has(id)).length,
      byLane,
    },
    laneOf,
    weaves,
  };
}

/**
 * HOME'S LIST (MESITA-2921, MESITA-4454, MESITA-7432): one
 * `catalog_rank_lanes` call ranks every gated place with the Proximity row, no
 * row cap; `orderFeed` puts the Premier slots in and shuffles each page with
 * the guest's `seed`, places this guest has been shown last on the first page.
 */
export async function selectCatalogPool<T extends PoolRow>(
  deps: PoolDeps<T> & {
    /** `catalog_rank_lanes`. */
    rankLanes: CatalogRankRpc;
    location: AreaLocation;
    /** The shuffle's seed, uint32. */
    seed: number;
    /** Places this guest has been shown (a `seenV: 2` request, MESITA-5170). */
    seen?: readonly string[];
  },
): Promise<CatalogPool> {
  const ranked = await rankAndGrowth(deps, deps.rankLanes, catalogRankLanesArgs(deps.cfg, deps.location, deps.families));
  return poolOf(deps, "proximity", ranked, deps.seed, deps.seen);
}

/**
 * A Catalog fill (MESITA-3057, Pato: "have all the ids … then populate with
 * data and the images"): the cards for ids Home already holds from a rank
 * answer's `order`, read through the same gates and scored from the same
 * point with the same feed's row, so each card carries the rank's `area`
 * and `distance_km`; an id in `adIds` sits in a Premier slot and is marked
 * `ad` (M-c). A fill never adds or removes an ad (M6). Rows a gate
 * now closes (inactive, family) drop out; the rest come back in the asked
 * order. No pass 1: nothing is ranked again.
 */
export async function selectCatalogFill<T extends PoolRow>(
  deps: RankedPoolDeps<T> & {
    location: AreaLocation;
    ids: readonly string[];
    /** `city` for a picked city's list; absent = Home's, `proximity`. */
    feed?: FeedKey;
    adIds?: readonly string[];
    /** id → the feed and slot it came from. */
    laneOf?: Readonly<Record<string, FeedLane>>;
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
    feed: deps.feed ?? "proximity",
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
 * point"): one `map_rank_lanes` call ranks every gated place within `radiusKm`
 * of the city's centre with the City row (MESITA-7432), paged like Home. Its
 * Distance, when above 0, measures from that centre. The cards are scored with
 * no point, so none shows a distance from it.
 */
export async function selectCityPool<T extends PoolRow>(
  deps: PoolDeps<T> & {
    /** `map_rank_lanes`. */
    rankMap: CatalogRankRpc;
    center: LatLng;
    radiusKm: number;
    /** The shuffle's seed, uint32. */
    seed: number;
  },
): Promise<CatalogPool> {
  const args = { ...mapRankLanesArgs(deps.cfg, deps.center, deps.radiusKm, deps.families, "city"), p_limit: deps.only ? KIND_RANK_LIMIT : CATALOG_ORDER_CAP };
  const ranked = await rankAndGrowth(deps, deps.rankMap, args);
  return poolOf({ ...deps, location: { kind: "none" } }, "city", ranked, deps.seed);
}

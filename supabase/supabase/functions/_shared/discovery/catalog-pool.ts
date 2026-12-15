// THE CATALOG POOL (split from area-pipeline.ts, MESITA-7031): Home's rank,
// woven and shuffled (`selectCatalogPool`), a picked city's list
// (`selectCityPool`) and the card fill by id (`selectCatalogFill`).

import type { AreaLocation, LatLng } from "./area-score.ts";
import { cutAtWeave, POOL_WEAVES, type RankMode, shuffleWeaves, weaveLanes } from "./pipeline-signals-weave.ts";
import { FEEDS, HOME_SPLIT, homeFeedKey, splitBatch } from "./discovery-feeds.ts";
import type { DiscoveryConfig } from "./discovery-config.ts";
import {
  isPremierRow,
  laneBatch,
  mixFor,
  recipeFor,
  recipeRow,
  type RecipeRow,
} from "./discovery-recipes.ts";
import { fetchGrowthTerms, type GrowthTerm } from "./review-growth.ts";
import type { AreaPoolPlace, AreaPoolSummary, PoolRow } from "./area-pool-shape.ts";
import { type CatalogRankRpc, CatalogReadError, cardsForIds, KNOWN_FAMILY_SLUGS, type RankedPoolDeps } from "./area-read.ts";
import { catalogRankLanesArgs, count, ids } from "./rank-lanes-sql.ts";
import { mapRankLanesArgs, selectAreaPool, weaveMap } from "./area-pipeline.ts";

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

/** What the two lanes held (MESITA-4454): the log line's numbers. */
type CatalogLaneStats = {
  /** Places in the Organic lane. */
  organic: number;
  /** Premier places past the gates (MESITA-5150: the Inorganic lane ranks
   *  every place; these are the ones that read "Promoted"). */
  premier: number;
  /** Places in the Inorganic lane: every gated place (MESITA-5150). */
  inorganicTotal: number;
  /** Ad-slot places on the first page, after the shuffle. */
  adsFirstPage: number;
  /** Places per lane after the weave's dedupe (MESITA-4517, MESITA-4548),
   *  keyed by recipe row. */
  byLane?: Record<string, number>;
};

type CatalogPool = {
  places: AreaPoolPlace[];
  summary: CatalogRankSummary;
  /** Ranked ids (MESITA-3057), the merged list, every weave shuffled (ad
   *  slots fixed, MESITA-5170), at most CATALOG_ORDER_CAP (MESITA-4462), cut
   *  on a weave boundary.
   *  Home fills cards by id. */
  order: string[];
  /** The Premier ids in ad slots, across the whole `order` (M-6): the ones
   *  that wear the blue seal. An ad slot holding a place with no plan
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
 *  one's is woven. `premier` is the Premier ids, the ones that read
 *  "Promoted". An organic lane gives its batch split by the feed's organic lane
 *  count (`splitBatch`; every Home feed has one, MESITA-5181).
 *  `answer` is the first SQL answer. */
async function weaveCatalog(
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
  // `inorganic` is every place in Premier's order; `premier` its Premier ids
  // (tier 1, or 2 for old Max days). An answer with no `inorganic` (an older
  // SQL, MESITA-5150) falls back to `premier`.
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

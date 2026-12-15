// consumer-catalog-list's rank and fill (MESITA-5448): everything after
// the index's refusals — the config read, the SQL rank or the fill, the
// vouchers and likers, the log line and the reply.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { stripInternal } from "./place-pool-shape.ts";
import type { PlaceProfileRow } from "./place-pool-shape.ts";
import { PLACE_CARD_COLUMNS } from "../places/place-columns.ts";
import { CATALOG_PAGE_SIZE_MAX } from "./discovery-map-config.ts";
import { isPremierRow, type RecipeRow } from "./discovery-recipes.ts";
import { loadDiscoveryConfigWithMeta } from "./discovery-config.ts";
import { areaPoolLogFields, resolveAreaLocation } from "./area-pipeline.ts";
import { CatalogReadError, type PoolBuilder } from "./area-read.ts";
import type { PoolRow } from "./area-pool-shape.ts";
import { selectCatalogFill, selectCatalogPool, selectCityPool } from "./catalog-pool.ts";
import type { CatalogMode, LatLngPoint } from "./catalog-request.ts";
import { withVouchersUpTo } from "../business/payments-list-row.ts";
import { readRecentLikers, withLikes } from "../social/place-likers.ts";
import { isUuid } from "../places/place-id.ts";
import { demoteSeen, readSeen } from "./catalog-seen.ts";
import { readPlaces } from "../places/place-read.ts";
import { areaForWire } from "./map-list.ts";

export type CatalogBody = {
  lat?: number;
  lng?: number;
  /** A picked city's circle, km (MESITA-6912): read only with
   *  `rankMode: "city"`. Home's two modes have no radius (MESITA-2909). */
  radiusKm?: unknown;
  /** Sent by old builds (MESITA-2500); ignored, only logged. */
  bounds?: unknown;
  /** Ignored (MESITA-2872): no Google stub comes back. */
  google?: boolean;
  /** Ignored (MESITA-2417); there is no reviews minimum (MESITA-2721). */
  minReviews?: unknown;
  /** Ignored (MESITA-2398); every build sends unified. */
  unified?: unknown;
  /** Ignored (MESITA-2516); `rankMode` is the guest's question. */
  prefer?: unknown;
  /** The family row's families (MESITA-2438); absent or empty = every family. */
  familyKeys?: unknown;
  /** Ignored (MESITA-3058): every non-fill request is a rank. */
  ids?: unknown;
  /** Ids from an `order` whose cards Home wants (MESITA-3057). */
  fill?: unknown;
  /** nearby | popular (MESITA-4454) | city (MESITA-6912). */
  rankMode?: unknown;
  /** The shuffle's seed, uint32, one per reload (MESITA-4454, MESITA-5170). */
  shuffleSeed?: unknown;
  /** The point the seed was made at (MESITA-4454, M-a). */
  seedLat?: unknown;
  seedLng?: unknown;
  /** With `fill`: the rank's ad-slot ids (MESITA-4454, M-c). */
  adIds?: unknown;
  /** Place ids Home has already shown (MESITA-4459; 3+ times unless
   *  `seenV` is 2, then at least once, MESITA-5170). */
  seen?: unknown;
  /** 2 = `seen` means "shown at least once" (MESITA-5170). */
  seenV?: unknown;
  /** With `fill`: id → the lane the rank wove it from (MESITA-4517). */
  laneOf?: unknown;
};

/** The rows a Home card can be woven from (MESITA-5162; four since
 *  MESITA-5176, eight since Home's one list and the city lanes). */
const FEED_ROWS: readonly RecipeRow[] = [
  // Home's one list (MESITA-6958).
  "places",
  "placesPremier",
  "nearby",
  "popular",
  "nearbyPremier",
  "popularPremier",
  // A picked city's list is woven from the Map and City lanes (MESITA-6912).
  "map",
  "mapPremier",
];

/** A fill's `laneOf`: absent is none; an object of uuid → a feed lane,
 *  else null. A lane name from before MESITA-5176 (an order a guest held
 *  across the deploy) is skipped, so that card scores with the mode's row. */
function readLaneOf(v: unknown): Record<string, RecipeRow> | null {
  if (v === undefined || v === null) return {};
  if (typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, RecipeRow> = {};
  for (const [id, row] of Object.entries(v as Record<string, unknown>)) {
    if (!isUuid(id) || typeof row !== "string") return null;
    if (!(FEED_ROWS as readonly string[]).includes(row)) continue;
    out[id] = row as RecipeRow;
  }
  return out;
}

/** A fill's ids, duplicates collapsed, or null when the list is empty, too
 *  long or holds a non-uuid. */
function readFill(v: unknown[]): string[] | null {
  const ids = [...new Set(v)];
  if (ids.length === 0 || ids.length > CATALOG_PAGE_SIZE_MAX) return null;
  return ids.every((id) => isUuid(id)) ? ids as string[] : null;
}

/** A fill's `adIds`: absent is none; an array of uuids, else null. */
function readAdIds(v: unknown): string[] | null {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return null;
  return v.every((id) => isUuid(id)) ? [...new Set(v as string[])] : null;
}

function wirePlaces(rows: unknown[]): PoolRow[] {
  return (rows as PlaceProfileRow[]).map((r) => {
    const out = stripInternal(r);
    return {
      ...out,
      id: r.id,
      photos: Array.isArray(out.photos) ? out.photos : [],
    } as PoolRow; // photos already effective via stripInternal
  });
}

/** A 400 with its code, logged under the request's id and mode. */
export function catalogRefusal(requestId: string, mode: "fill" | "rank") {
  return (code: string, error: string, extra: Record<string, unknown> = {}) => {
    console.warn(JSON.stringify({ fn: "consumer-catalog-list", event: code, requestId, mode, ...extra }));
    return json({ ok: false, code, error, ...extra, requestId }, 400);
  };
}

/** `demoteSeen` that leaves the fixed ids (ad slots) where they are. */
function demoteSeenAround(
  order: readonly string[],
  seen: readonly string[],
  page: number,
  fixed: ReadonlySet<string>,
): string[] {
  const n = Math.min(order.length, Math.max(0, Math.floor(page)));
  const head = order.slice(0, n);
  const movable = head.filter((id) => !fixed.has(id));
  const moved = demoteSeen(movable, seen, movable.length);
  let next = 0;
  return [...head.map((id) => (fixed.has(id) ? id : moved[next++])), ...order.slice(n)];
}

/** A rank (no `fill`) or a fill, once every up-front refusal has passed. */
export async function listCatalog(
  ctx: { admin: SupabaseClient },
  input: {
    body: CatalogBody;
    requestId: string;
    fill: unknown[] | null;
    mode: "fill" | "rank";
    families: string[];
    rankMode: CatalogMode;
    seeded: { seed: number; sent: boolean };
    center: LatLngPoint | null;
    /** A city rank's circle (MESITA-6912); null for Nearby and Popular. */
    cityRadiusKm: number | null;
    /** The signed-in viewer, or null: only Home's likes bar reads it
     *  (MESITA-6214), to hide likers blocked either way. */
    viewerId: string | null;
  },
): Promise<Response> {
  const { admin } = ctx;
  const { body, requestId, fill, mode, families, rankMode, seeded, center, viewerId, cityRadiusKm } = input;
  // A city scores with the Map and City lanes and no point: no card carries
  // a distance from the city's centre (MESITA-6912).
  const city = rankMode === "city";
  const scoreMode = city ? "map" as const : rankMode;
  const refuse = catalogRefusal(requestId, mode);

  const loaded = await loadDiscoveryConfigWithMeta(admin);
  const cfg = loaded.cfg;
  if (loaded.clamped.length > 0) {
    console.warn(JSON.stringify({
      fn: "consumer-catalog-list",
      event: "config_clamped",
      requestId,
      clamped: loaded.clamped,
    }));
  }
  // Home ranks from a point or nothing (MESITA-2500), with no radius
  // (MESITA-2909): the point only scores.
  if (body.bounds !== undefined && body.bounds !== null) {
    console.log(JSON.stringify({ fn: "consumer-catalog-list", event: "bounds_ignored" }));
  }
  const location = city ? resolveAreaLocation(null, null) : resolveAreaLocation(center, null);

  const started = Date.now();
  const readError = (err: CatalogReadError) => {
    const at = err.pass === 1 ? { page: err.at } : { chunk: err.at };
    console.error(JSON.stringify({
      fn: "consumer-catalog-list",
      event: "catalog_page_error",
      requestId,
      mode,
      rankMode,
      pass: err.pass,
      ...at,
      pgCode: err.pgCode,
      message: err.message,
    }));
    return json({
      ok: false,
      code: "catalog_read_failed",
      error: "Catalog read failed",
      pass: err.pass,
      ...at,
      requestId,
    }, 502);
  };
  const read = (columns: string) =>
    readPlaces(admin, columns).eq("state", "active") as unknown as PoolBuilder;

  if (fill !== null) {
    const ids = readFill(fill);
    const adIds = readAdIds(body.adIds);
    const laneOf = readLaneOf(body.laneOf);
    if (ids === null || adIds === null || laneOf === null) {
      return refuse("fill_invalid", "fill takes 1 to 100 place ids; adIds takes place ids; laneOf maps place ids to lanes", {
        n: fill.length,
      });
    }
    let filled: Awaited<ReturnType<typeof selectCatalogFill<PoolRow>>>;
    try {
      filled = await selectCatalogFill<PoolRow>({
        read,
        cfg,
        location,
        families,
        cardColumns: PLACE_CARD_COLUMNS,
        wire: wirePlaces,
        // A later page scores on the same growth terms as page 1.
        growthBases: (args) => admin.rpc("discovery_growth_bases", args),
        ids,
        mode: scoreMode,
        adIds,
        laneOf,
      });
    } catch (err) {
      if (!(err instanceof CatalogReadError)) throw err;
      return readError(err);
    }
    console.log(JSON.stringify({
      fn: "consumer-catalog-list",
      event: "catalog_fill",
      requestId,
      mode,
      rankMode,
      ms: Date.now() - started,
      location: location.kind,
      familyKeys: families,
      ...filled.summary,
    }));
    // The tile's voucher line (MESITA-3312), two reads for the page; every
    // offer the place sells, whoever looks (MESITA-4292).
    // Home's likes preview (MESITA-5226, MESITA-5601): each place's stored top
    // three likers, the lead's first name and the stored total, beside the vouchers;
    // a signed-in viewer never sees a liker blocked either way (MESITA-6214).
    const [fillPlaces, fillLikes] = await Promise.all([
      withVouchersUpTo(admin, filled.places),
      readRecentLikers(admin, filled.places.map((p) => p.id), { requestId, mode }, viewerId),
    ]);
    return json({
      ok: true,
      rankMode,
      places: withLikes(fillPlaces, fillLikes).map((p) =>
        "area" in p ? { ...p, area: areaForWire(p.area as never, cfg.general.showScores) } : p
      ),
      summary: filled.summary,
    });
  }

  const seenV2 = body.seenV === 2;
  let pool: Awaited<ReturnType<typeof selectCatalogPool<PoolRow>>>;
  try {
    pool = city && center !== null && cityRadiusKm !== null
      ? await selectCityPool<PoolRow>({
        // The Map's SQL over the city's circle (MESITA-6912): no new backend.
        rankMap: (args) => admin.rpc("map_rank_lanes", args),
        growthBases: (args) => admin.rpc("discovery_growth_bases", args),
        read,
        cfg,
        families,
        cardColumns: PLACE_CARD_COLUMNS,
        wire: wirePlaces,
        center,
        radiusKm: cityRadiusKm,
      })
      : await selectCatalogPool<PoolRow>({
      // The rank itself is SQL (MESITA-3059): every gated place, no row cap.
      rankLanes: (args) => admin.rpc("catalog_rank_lanes", args),
      growthBases: (args) => admin.rpc("discovery_growth_bases", args),
      read,
      cfg,
      location,
      families,
      // Card columns only: no Catalog signal reads the summary vector, so the
      // pool does not select it (MESITA-2328).
      cardColumns: PLACE_CARD_COLUMNS,
      wire: wirePlaces,
      mode: rankMode === "city" ? "popular" : rankMode,
      seed: seeded.seed,
      // MESITA-5170: a `seenV: 2` list orders the first-screen pool.
      ...(seenV2 ? { seen: readSeen(body.seen) } : {}),
    });
  } catch (err) {
    if (!(err instanceof CatalogReadError)) throw err;
    return readError(err);
  }

  // The tile's voucher line (MESITA-3312), two reads for the page; every
  // offer the place sells, whoever looks (MESITA-4292).
  const page = pool.summary.pageSize ?? pool.places.length;
  // Older builds (no `seenV: 2`): sink ids shown 3+ times on page 1. A
  // `seenV: 2` list already ordered the pool, so nothing is demoted twice.
  // Ad slots are fixed: the demotion moves only the other ids around them.
  const fixed = new Set([
    ...pool.adIds,
    ...Object.entries(pool.laneOf).filter(([, row]) => isPremierRow(row)).map(([id]) => id),
  ]);
  const order = seenV2 ? pool.order : demoteSeenAround(pool.order, readSeen(body.seen), page, fixed);
  const byId = new Map(pool.places.map((p) => [p.id, p]));
  const shown = [];
  for (const id of order.slice(0, page)) {
    const row = byId.get(id);
    if (row) shown.push(row);
  }
  const pageRows = shown.length > 0 ? shown : pool.places;
  const [vouchered, likes] = await Promise.all([
    withVouchersUpTo(admin, pageRows),
    readRecentLikers(admin, pageRows.map((p) => p.id), { requestId, mode }, viewerId),
  ]);
  const places = withLikes(vouchered, likes).map((p) =>
    "area" in p ? { ...p, area: areaForWire(p.area as never, cfg.general.showScores) } : p
  );

  console.log(JSON.stringify({
    fn: "consumer-catalog-list",
    wire: "unified",
    requestId,
    mode,
    rankMode,
    ms: Date.now() - started,
    location: location.kind,
    cityRadiusKm,
    familyKeys: families,
    ...pool.summary,
    organic: pool.lanes.organic,
    premier: pool.lanes.premier,
    adsFirstPage: pool.lanes.adsFirstPage,
    inorganicTotal: pool.lanes.inorganicTotal,
    byLane: pool.lanes.byLane,
    weaves: pool.weaves.slice(0, 5),
    seed: seeded.seed,
    seedSent: seeded.sent,
    seenV2,
    seenSent: readSeen(body.seen).length,
    preShuffle: pool.preShuffle,
    updatedAt: loaded.updatedAt,
    ...areaPoolLogFields(pool.places),
  }));

  return json({
    ok: true,
    // No radius on the wire: the Catalog has none and the location sheet
    // names none (MESITA-2914).
    location: city ? { kind: "city", radiusKm: cityRadiusKm } : { kind: location.kind },
    rankMode,
    pageSize: pool.summary.pageSize,
    total: pool.summary.total,
    order,
    adIds: pool.adIds,
    lanes: true,
    laneOf: pool.laneOf,
    weaves: pool.weaves,
    // The pre-shuffle ranks are score readout: empty with Show Scores off.
    preShuffle: cfg.general.showScores ? pool.preShuffle : {},
    seed: seeded.seed,
    updatedAt: loaded.updatedAt,
    showScores: cfg.general.showScores,
    places,
    summary: pool.summary,
  });
}

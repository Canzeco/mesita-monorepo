// THE AREA'S READS (split from area-pipeline.ts, MESITA-7031): the Mesita pool
// query with its gates pushed down, and the card read by id the Map and the
// Catalog share.

import { applyBboxPredicate, type BboxQuery, nearbyBbox } from "../core/geo.ts";
import { applyGeneralGateQuery, type FilterableQuery } from "./discovery-general-gate.ts";
import { FAMILIES } from "../places/place-taxonomy.ts";
import type { LatLng } from "./area-score.ts";
import type { DiscoveryConfig } from "./discovery-config.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import type { PoolRow } from "./area-pool-shape.ts";

// ── The Mesita read ─────────────────────────────────────────────────────

/** The builder `mesitaPoolQuery` needs (supabase-js satisfies it). */
type MesitaPoolQuery<Q> =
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
// Neither walks rows. Both rank every gated place in one SQL
// statement and read cards only for the ids they keep:
//   - the Map: `map_rank_lanes`, catalog_rank_lanes' bbox variant (the box
//     and the Radius gate, ties by id), answers both orders' first ids, the
//     Premier ids and where each kept place sits; the slots go in here
//     (`orderFeed`), the top `map.placesShown` get cards, the
//     next ones up to `map.dotsShown` come back as dots (MESITA-6206).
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

export type RankedPoolDeps<T extends PoolRow> = {
  read: CatalogRead;
  cfg: Pick<DiscoveryConfig, "general" | "map" | "params" | "premierHidden">;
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
export const KNOWN_FAMILY_SLUGS: readonly string[] = FAMILIES
  .map((f) => f.slug as string)
  .filter((s) => s !== "undefined");

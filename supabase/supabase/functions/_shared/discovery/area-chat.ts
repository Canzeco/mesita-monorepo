// CHAT'S MESITA READ (split from area-pipeline.ts, MESITA-7031): every ready
// Mesita place around the guest, ranked with the Catalog's Nearby score.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type AreaLocation, type LatLng, rankArea } from "./area-score.ts";
import type { DiscoveryConfig } from "./discovery-config.ts";
import { mixFor, recipeFor, type SignalParams } from "./discovery-recipes.ts";
import { NO_SCREEN_RADIUS_KM } from "./discovery-map-config.ts";
import { fetchGrowthTerms, type GrowthTerm } from "./review-growth.ts";
import { readPlaces } from "../places/place-read.ts";
import { mesitaCandidate, roundedKm } from "./area-pool-shape.ts";
import { CATALOG_SCAN_PAGE, CATALOG_SCAN_PAGES_MAX, KNOWN_FAMILY_SLUGS, mesitaPoolQuery, type PoolBuilder } from "./area-read.ts";

// ── Chat's Mesita read (MESITA-2339) ────────────────────────────────────

type MesitaOpts = {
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
 * (MESITA-2925). No Google call. Null on error.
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

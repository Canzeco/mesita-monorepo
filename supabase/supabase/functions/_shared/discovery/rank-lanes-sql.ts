// THE SQL RANK'S ARGUMENTS (split from area-pipeline.ts, MESITA-7031): what
// `catalog_rank_lanes` and `map_rank_lanes` are asked, and how their answers'
// ids and counts are read.

import type { AreaLocation } from "./area-score.ts";
import type { RankMode } from "./pipeline-signals-weave.ts";
import type { DiscoveryConfig } from "./discovery-config.ts";
import { mixFor, recipeFor, recipeRow, type RecipeRow } from "./discovery-recipes.ts";
import { premierFactorOf } from "../premier/boost.ts";
import { KNOWN_FAMILY_SLUGS } from "./area-read.ts";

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
export function laneConfig(row: ReturnType<typeof recipeRow>) {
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

type CatalogRankLaneConfig = ReturnType<typeof laneConfig>;
type CatalogRankLanesArgs = ReturnType<typeof gateArgs> & {
  p_config: { organic: CatalogRankLaneConfig; ad: CatalogRankLaneConfig; premier1: number; premier2: number };
};

export const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
export const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

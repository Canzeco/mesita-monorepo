// THE SQL RANK'S ARGUMENTS (split from area-pipeline.ts, MESITA-7031): what
// `catalog_rank_lanes` and `map_rank_lanes` are asked, and how their answers'
// ids and counts are read.

import type { AreaLocation } from "./area-score.ts";
import type { FeedKey } from "./discovery-feeds.ts";
import type { DiscoveryConfig } from "./discovery-config.ts";
import { feedRecipe, feedRow } from "./discovery-feed-params.ts";
import type { Recipe } from "./pipeline-signals-score.ts";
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

/** One pick's numbers as the SQL ranks read them from p_config. */
function laneConfig(r: Recipe) {
  return {
    halfKm: r.halfKm,
    distanceExp: r.distanceExp,
    googleExp: r.googleExp,
    starsExp: r.starsExp ?? 1,
    premierExp: r.premierExp,
    foursquareExponent: r.foursquareExponent,
    commerceFactor: r.commerceFactor,
    timingExp: r.timingExp ?? 0,
  };
}

/** One feed's row as the SQL ranks read it (MESITA-7432). They answer two
 *  orders of the same places on the same numbers: `organic` by the score, `ad`
 *  by the score × Premier (exponent 1), which the Premier slots pick from. */
export function feedConfig(feed: FeedKey, cfg: Pick<DiscoveryConfig, "params">) {
  const m = feedRow(feed, cfg).premier;
  return {
    organic: laneConfig(feedRecipe(feed, "regular", cfg)),
    ad: laneConfig(feedRecipe(feed, "premier", cfg)),
    premier1: premierFactorOf(1, m),
    premier2: premierFactorOf(2, m),
  };
}

/** `catalog_rank_lanes`' arguments: the gates and the Proximity row. Every
 *  number comes from the TypeScript config; SQL owns the arithmetic only. */
export function catalogRankLanesArgs(
  cfg: Pick<DiscoveryConfig, "general" | "map" | "params">,
  location: AreaLocation,
  families: readonly string[],
) {
  return { ...gateArgs(cfg, location, families), p_config: feedConfig("proximity", cfg) };
}

export const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
export const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

// What each Discovery card saves (MESITA-4454), split from catalog.ts
// (MESITA-7206): the slice names, and how a card's edits are laid over the
// live blob. catalog.ts re-exports all three, so importers read it there.

import { LANE_KEYS, type DiscoveryConfig, type Recipe, type RecipeRow, type Recipes } from "./catalog";

/** A card's share of the blob. Each Discovery card names its own in
 *  PipelineBoxes.tsx's BOX_SLICES; no two cards share one. */
export type DiscoverySlice =
  // The Map display card (MESITA-4454): the reload timing of `map`, never
  // the floors. The pin counts moved to
  // `mapSize` (MESITA-5267).
  | "mapDisplay"
  // The Map's pins and marks: `map.placesShown` and `map.dotsShown`, nothing
  // else. Lanes' Size column under MESITA-5267; Feeds' Map section since MESITA-5276.
  | "mapSize"
  // The place floors (MESITA-7327): `map.minRating`, `minReviews` and
  // `minPopularity`, what Create, Find and Google Search may admit.
  | "mapFloors"
  | "nameDeep"
  // The Lanes card (MESITA-5151, was Ranking): every recipe row's keys
  // (`LANE_KEYS`, `batch` included since MESITA-5262), laid over the live rows.
  | "lanes"
  // The Feeds card (MESITA-5151, was Mixing): `params.mix` only (the batches
  // moved to Lanes, MESITA-5262).
  | "feeds"
  // The Social card (MESITA-4572): `social`, sent whole: the feed's length
  // and the three likes ranking parameters (MESITA-5693).
  | "social"
  // Settings › Memo's two cards (MESITA-7173): `chat` and `deep`.
  | "memoVoice"
  | "memoSearch"
  // Name's Locations switch (MESITA-2319).
  | "nameLocations"
  // Name's idle seconds and Name by Admin's caps (MESITA-2322).
  | "nameIdle"
  | "nameAdmin"
  // Name's Minimum Popularity (MESITA-3086): only the Search bars card writes it.
  | "nameFloor"
  // `params.popularity.root` (MESITA-6210): only the Search bars card writes it.
  | "popularityRoot";

/** The `map` keys the Map display card owns (MESITA-4454): reload timing
 *  since MESITA-5267. */
const MAP_DISPLAY_KEYS = ["reloadIdleSec", "reloadMinViewportPct"] as const;
/** The `map` keys Feeds' Map section owns (MESITA-5276; Lanes' Size under MESITA-5267). */
const MAP_SIZE_KEYS = ["placesShown", "dotsShown"] as const;
/** The `map` keys the Map card's Place floors own (MESITA-7327). */
export const MAP_FLOOR_KEYS = ["minRating", "minReviews", "minPopularity"] as const;

function pick<T extends object, K extends keyof T>(o: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) out[k] = o[k];
  return out;
}

/** `keys` of every row in `sent`, laid over `live` row by row, over the
 *  union of both row sets so no row is dropped (MESITA-5151). */
function layRecipes(live: Recipes, sent: Recipes, keys: readonly (keyof Recipe)[]): Recipes {
  const out = { ...live } as Recipes;
  const rows = new Set<RecipeRow>([...(Object.keys(live) as RecipeRow[]), ...(Object.keys(sent) as RecipeRow[])]);
  for (const row of rows) {
    const from = sent[row];
    const base = live[row] ?? from;
    if (!base) continue;
    const next = { ...base };
    if (from) for (const k of keys) (next as Record<string, unknown>)[k] = from[k];
    out[row] = next;
  }
  return out;
}

/** `live` with the `slices` of `edited` laid over it, and nothing else of
 *  `edited`. A save lays a card's edits over a fresh read this way, and a card
 *  lays its own edits over another card's saved answer the same way
 *  (MESITA-6015), so the numbers it shows from other cards are never stale. */
export function laySlices(
  live: DiscoveryConfig,
  edited: DiscoveryConfig,
  slices: readonly DiscoverySlice[],
): DiscoveryConfig {
  const keys = new Set(slices);
  return {
    ...live,
    general: {
      ...live.general,
    },
    map: {
      ...live.map,
      ...(keys.has("mapDisplay") ? pick(edited.map, MAP_DISPLAY_KEYS) : null),
      ...(keys.has("mapSize") ? pick(edited.map, MAP_SIZE_KEYS) : null),
      ...(keys.has("mapFloors") ? pick(edited.map, MAP_FLOOR_KEYS) : null),
    },
    name: {
      ...live.name,
      deep: keys.has("nameDeep") ? edited.name.deep : live.name.deep,
      locations: keys.has("nameLocations") ? edited.name.locations : live.name.locations,
      idleSec: keys.has("nameIdle") ? edited.name.idleSec : live.name.idleSec,
      admin: keys.has("nameAdmin") ? edited.name.admin : live.name.admin,
      popularityFloor: keys.has("nameFloor") ? edited.name.popularityFloor : live.name.popularityFloor,
    },
    params: {
      ...live.params,
      popularity: keys.has("popularityRoot")
        ? { ...live.params.popularity, root: edited.params.popularity.root }
        : live.params.popularity,
      recipes: keys.has("lanes")
        ? layRecipes(live.params.recipes, edited.params.recipes, LANE_KEYS)
        : live.params.recipes,
      ...(keys.has("feeds") ? { mix: edited.params.mix } : null),
    },
    chat: keys.has("memoVoice") ? edited.chat : live.chat,
    deep: keys.has("memoSearch") ? edited.deep : live.deep,
    social: keys.has("social") ? edited.social : live.social,
  };
}

/** True when the `slices` read the same in `loaded` and `fresh`: what a card
 *  loaded still stands, so a 409 caused by another card's or another
 *  section's save is safe to resend on the fresh stamp (MESITA-6015). */
export function sameSlices(
  loaded: DiscoveryConfig,
  fresh: DiscoveryConfig,
  slices: readonly DiscoverySlice[],
): boolean {
  return JSON.stringify(laySlices(fresh, loaded, slices)) === JSON.stringify(fresh);
}

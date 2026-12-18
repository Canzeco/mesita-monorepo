// What each Discovery card saves (MESITA-4454), split from catalog.ts
// (MESITA-7206): the slice names, and how a card's edits are laid over the
// live blob. catalog.ts re-exports all three, so importers read it there.

import type { DiscoveryConfig } from "./catalog";

/** A card's share of the blob. Each Discovery card names its own in
 *  PipelineBoxes.tsx's BOX_SLICES; no two cards share one. */
export type DiscoverySlice =
  // The Map card: `map`'s pins, marks and reload timing, nothing else
  // (MESITA-4454, MESITA-7432).
  | "map"
  | "nameDeep"
  // The Feeds card: the whole table, `params.feeds` (MESITA-7432).
  | "feeds"
  // The Social card (MESITA-4572): `social`, sent whole: the feed's length
  // and ranking (MESITA-6938).
  | "social"
  // Settings › Memo's two cards (MESITA-7173): `chat` and `deep`.
  | "memoVoice"
  | "memoSearch"
  // Name's Locations switch (MESITA-2319).
  | "nameLocations"
  // Name's idle seconds and Name by Admin's caps (MESITA-2322).
  | "nameIdle"
  | "nameAdmin";

/** The `map` keys the Map card owns. */
const MAP_KEYS = ["placesShown", "dotsShown", "reloadIdleSec", "reloadMinViewportPct"] as const;

function pick<T extends object, K extends keyof T>(o: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) out[k] = o[k];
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
      ...(keys.has("map") ? pick(edited.map, MAP_KEYS) : null),
    },
    name: {
      ...live.name,
      deep: keys.has("nameDeep") ? edited.name.deep : live.name.deep,
      locations: keys.has("nameLocations") ? edited.name.locations : live.name.locations,
      idleSec: keys.has("nameIdle") ? edited.name.idleSec : live.name.idleSec,
      admin: keys.has("nameAdmin") ? edited.name.admin : live.name.admin,
    },
    params: {
      ...live.params,
      ...(keys.has("feeds") ? { feeds: edited.params.feeds } : null),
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

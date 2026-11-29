// Discovery's feeds (MESITA-5151; three lanes and four feeds since
// MESITA-5162, Pato 2026-11-29).
//
// A LANE is one recipe row: the numbers in one score (discovery-config.ts
// `params.recipes`). There are three: Nearby and Popular (organic) and
// Premier (inorganic, the ad slots). A FEED is what a guest sees: its
// organic lanes and Premier woven by their batches (`weaveLanes`,
// pipeline-signals.ts). Home has three feeds (one per chip); the Map one.
// Home Family alternates Nearby and Popular, each giving half its batch per
// round (`splitBatch`). The Map ranks Popular and Premier with no Proximity:
// distance is its screen circle, never its score. Pay and Prepay are lanes
// but not feeds: nothing weaves them.
//
// No imports on purpose: the admin keeps a plain twin
// (apps/web-admin/src/app/(app)/filters-config/discovery-feeds.ts) and
// `discovery-surface.contract.test.ts` pins the two equal.

export const FEED_KEYS = ["nearby", "popular", "family", "map"] as const;
export type FeedKey = (typeof FEED_KEYS)[number];

export type Feed = {
  /** The admin's row name. */
  name: string;
  /** The organic lanes, in weave order (an earlier lane claims a shared
   *  place first). */
  organic: readonly string[];
  inorganic: string;
  /** False on the Map: Proximity is left out of every lane's score. */
  distance: boolean;
};

/** Every feed and the lanes it is woven from. The keys are recipe rows. */
export const FEEDS: Record<FeedKey, Feed> = {
  nearby: { name: "Home Nearby", organic: ["nearby"], inorganic: "premier", distance: true },
  popular: { name: "Home Popular", organic: ["popular"], inorganic: "premier", distance: true },
  family: { name: "Home Family", organic: ["nearby", "popular"], inorganic: "premier", distance: true },
  map: { name: "Map", organic: ["popular"], inorganic: "premier", distance: false },
};

/** One organic lane's share of a round in a feed of `lanes` organic lanes:
 *  its batch split evenly, at least 1 (Home Family: 10 → 5 Nearby + 5
 *  Popular). */
export function splitBatch(batch: number, lanes: number): number {
  const b = Number.isFinite(batch) && batch >= 1 ? Math.floor(batch) : 1;
  const n = Number.isFinite(lanes) && lanes >= 1 ? Math.floor(lanes) : 1;
  return Math.max(1, Math.floor(b / n));
}

/** How many places one full weave holds (`weaveLanes` with one organic and
 *  one inorganic lane, both longer than their batches): the organic batch,
 *  plus one inorganic place after every `cadence` organic places, at most
 *  the inorganic batch. Cadence 0 = organic only. The last weave can be
 *  shorter when a lane runs out. `inorganic` is 0 when the cadence is larger
 *  than the organic batch: that feed shows no ads. Null for a value that is
 *  not a usable number (an empty admin field). */
export function perWeave(
  organicBatch: number,
  inorganicBatch: number,
  cadence: number,
): { organic: number; inorganic: number; total: number } | null {
  if (![organicBatch, inorganicBatch, cadence].every((n) => typeof n === "number" && Number.isFinite(n))) {
    return null;
  }
  // weaveLanes reads a batch under 1 as 1 and floors both batches and the cadence.
  const o = Math.max(1, Math.floor(organicBatch));
  const i = Math.max(1, Math.floor(inorganicBatch));
  const every = Math.floor(cadence);
  const inorganic = every > 0 ? Math.min(i, Math.floor(o / every)) : 0;
  return { organic: o, inorganic, total: o + inorganic };
}

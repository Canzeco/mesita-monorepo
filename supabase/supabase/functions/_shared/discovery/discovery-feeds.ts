// Discovery's feeds (MESITA-5151; seven lanes since MESITA-5202, Pato
// 2026-11-29: "Nearby Organic, Nearby Inorganic, Popular Organic, Popular
// Inorganic, Map Organic, Map Inorganic, Paypage Inorganic").
//
// A LANE is one recipe row: the numbers in one score (discovery-config.ts
// `params.recipes`). Each feed has its own pair: Nearby, Popular and Map
// Organic (keys `nearby`, `popular`, `map`) and their Inorganic lanes, the
// ad slots (keys `nearbyPremier`, `popularPremier`, `mapPremier`). A FEED is what a guest sees: its organic lane
// and its Premier lane woven by their batches (`weaveLanes`,
// pipeline-signals.ts). Home's top bar picks Nearby or Popular; a family
// chip under it narrows that feed to the family. Home Family is gone
// (MESITA-5181, Pato: "remove older"). The Map ranks
// Map Organic and Map Inorganic with no Proximity:
// distance is its screen circle, never its score. Paypage Inorganic (`pay`)
// is a lane but not a feed: nothing weaves it.
//
// No imports on purpose: the admin keeps a plain copy
// (apps/web-admin/src/app/(app)/filters-config/discovery-feeds.ts) without
// `homeFeedKey`, and `discovery-surface.contract.test.ts` pins FEED_KEYS,
// FEEDS, splitBatch and perWeave equal.

/** MESITA-6958 (Pato 2026-12-14): Home is one list, Places, while the
 *  catalog is thin. False = every Home rank (nearby, popular or no mode)
 *  reads the Places lanes, and the Nearby and Popular lanes are read by
 *  nothing: their stored rows stay as they were. True brings the two Home
 *  feeds back with those rows; the phone's `SPLIT_POINT_BAR` goes with it. */
export const HOME_SPLIT: boolean = false;

export const FEED_KEYS = ["places", "nearby", "popular", "map"] as const;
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
  places: { name: "Home Places", organic: ["places"], inorganic: "placesPremier", distance: true },
  nearby: { name: "Home Nearby", organic: ["nearby"], inorganic: "nearbyPremier", distance: true },
  popular: { name: "Home Popular", organic: ["popular"], inorganic: "popularPremier", distance: true },
  map: { name: "Map", organic: ["map"], inorganic: "mapPremier", distance: false },
};

/** The feeds in use: Home Places and the Map, or Home Nearby, Home Popular
 *  and the Map when Home is split. */
export const LIVE_FEED_KEYS: readonly FeedKey[] = HOME_SPLIT ? ["nearby", "popular", "map"] : ["places", "map"];

/** The feed a Home rank weaves: the mode's own when Home is split, else Places. */
export const homeFeedKey = (mode: "nearby" | "popular"): FeedKey => (HOME_SPLIT ? mode : "places");

/** True for a recipe row no live feed reads (the Nearby and Popular lanes
 *  while Home is one list). Rows outside every feed (the payment lanes) are
 *  never idle. */
export const isIdleLane = (row: string): boolean =>
  FEED_KEYS.some((k) => FEEDS[k].organic.includes(row) || FEEDS[k].inorganic === row) &&
  !LIVE_FEED_KEYS.some((k) => FEEDS[k].organic.includes(row) || FEEDS[k].inorganic === row);

/** One organic lane's share of a round in a feed of `lanes` organic lanes:
 *  its batch split evenly, at least 1 (every feed has one lane since
 *  MESITA-5181, so its whole batch). */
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

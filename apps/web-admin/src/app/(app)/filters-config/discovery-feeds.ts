// Discovery's feeds (MESITA-5151, Pato: "Lanes ... each independent lane how
// it works · Feeds ... built of lanes, then they mix").
//
// A LANE is one recipe row: the numbers in one score (discovery-config.ts
// `params.recipes`). A FEED is what a guest sees: one organic lane and one
// inorganic lane woven by their batches (`weaveLanes`, pipeline-signals.ts).
// Home has three feeds (one per chip) and the Map two (a family chip reads
// Map Family). Pay and Prepay are not feeds: nothing weaves them.
//
// ADMIN TWIN of supabase/functions/_shared/discovery-feeds.ts (Vercel's root
// is apps/web-admin, so the console cannot import the server file). No
// imports on purpose; `discovery-surface.contract.test.ts` pins the two equal.

export const FEED_KEYS = ["nearby", "popular", "family", "mapPopular", "mapFamily"] as const;
export type FeedKey = (typeof FEED_KEYS)[number];

export type Feed = {
  /** The admin's row name. */
  name: string;
  organic: string;
  inorganic: string;
};

/** Every feed and the two lanes it is woven from. The keys are recipe rows;
 *  Home Family keeps its organic key `catalogFamilyClose`. */
export const FEEDS: Record<FeedKey, Feed> = {
  nearby: { name: "Home Nearby", organic: "catalogNearbyOrganic", inorganic: "catalogNearbyInorganic" },
  popular: { name: "Home Popular", organic: "catalogPopularOrganic", inorganic: "catalogPopularInorganic" },
  family: { name: "Home Family", organic: "catalogFamilyClose", inorganic: "catalogFamilyCloseInorganic" },
  mapPopular: { name: "Map Popular", organic: "mapOrganic", inorganic: "mapInorganic" },
  mapFamily: { name: "Map Family", organic: "mapFamilyOrganic", inorganic: "mapFamilyInorganic" },
};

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

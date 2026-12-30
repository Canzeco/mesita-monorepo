import { unstable_cache } from "next/cache";

import { invokeEF } from "@/lib/api/_invoke";
import { serverSupabase } from "@/lib/supabase/server";

// EVERY PLACE ON MESITA, FOR THE SERVER (MESITA-6441, MESITA-8167): one read,
// kept an hour, that the sitemap and the Guide's cities share. consumer-catalog-list
// ranks every ready Mesita place, no row cap, and answers `order` (every
// ranked id) with the first page's cards; `fill` returns the cards of up to
// 100 of those ids. One rank from a fixed point in Monterrey, then fills in
// chunks of 100, needs no backend change. The point only orders the list; no
// place is left out for being far.
//
// IT THROWS when any part fails, so a failed read is never kept: each caller
// decides what a page without it shows. Only what they need is kept.

/** Where the rank is asked from: Monterrey's centre (Macroplaza). */
const RANK_POINT = { lat: 25.6697, lng: -100.3094 } as const;
const FILL_MAX = 100;
const KEPT_SECONDS = 3600;

export type ListedPlace = {
  id: string;
  slug: string | null;
  lat: number | null;
  lng: number | null;
  /** When its page last changed, ISO; null when unknown. */
  enrichedAt: string | null;
};

/** What a kept read says, and when it was read: the cache answers with an old
 *  entry first and refreshes behind it, so an entry can outlive its hour. */
export type KeptPlaces = { at: number; places: ListedPlace[] };

type Card = Record<string, unknown>;

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;
const coord = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

async function read(): Promise<KeptPlaces> {
  const client = serverSupabase();
  const ask = (more: Record<string, unknown>) =>
    invokeEF<{ order?: unknown; places?: Card[] }>(
      client,
      "consumer-catalog-list",
      { ...RANK_POINT, rankMode: "popular", ...more },
    );
  const rank = await ask({});
  if (!Array.isArray(rank.order)) throw new Error("no order in the answer");
  const order = rank.order.filter((id): id is string => typeof id === "string");
  const cards = new Map<string, Card>();
  const keep = (rows: Card[] | undefined) => {
    for (const c of rows ?? [])
      if (typeof c.id === "string") cards.set(c.id, c);
  };
  keep(rank.places);
  const missing = order.filter((id) => !cards.has(id));
  for (let i = 0; i < missing.length; i += FILL_MAX)
    keep((await ask({ fill: missing.slice(i, i + FILL_MAX) })).places);
  return {
    at: Date.now(),
    places: order.flatMap((id) => {
      const c = cards.get(id);
      if (!c) return [];
      return [
        {
          id,
          slug: text(c.slug),
          lat: coord(c.lat),
          lng: coord(c.lng),
          enrichedAt: text(c.enriched_at),
        },
      ];
    }),
  };
}

/** Every place, best known first. Throws. The key's version changes with the
 *  shape. */
export const allPlaces = unstable_cache(read, ["all-places", "v1"], {
  revalidate: KEPT_SECONDS,
});

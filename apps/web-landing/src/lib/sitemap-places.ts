import type { MetadataRoute } from "next";

import { invokeEF } from "@/lib/api/_invoke";
import { placeCanonicalPath } from "@/lib/place-jsonld";
import { siteUrl } from "@/lib/site";
import { serverSupabase } from "@/lib/supabase/server";

// EVERY PLACE PAGE IN THE SITEMAP (MESITA-6441). consumer-catalog-list ranks
// every ready Mesita place, no row cap, and answers `order` (every ranked
// id) with the first page's cards; `fill` returns the cards of up to 100 of
// those ids. One rank from a fixed point in Monterrey, then fills in chunks
// of 100, gives each place's slug and enriched_at with no backend change.
// The point only orders the list; no place is left out for being far.
// A place with no slug, or a slug that is a route word, is skipped. ANY
// failure returns [] and logs: the static sitemap must never break.

/** Where the rank is asked from: Monterrey's centre (Macroplaza). */
const RANK_POINT = { lat: 25.6697, lng: -100.3094 } as const;
const FILL_MAX = 100;

type Card = { id?: unknown; slug?: unknown; enriched_at?: unknown };

function toEntry(
  card: Card,
  usable: (slug: string) => boolean,
): MetadataRoute.Sitemap[number] | null {
  const path = placeCanonicalPath(card.slug);
  if (!path || !usable(String(card.slug).trim())) return null;
  const at =
    typeof card.enriched_at === "string" ? new Date(card.enriched_at) : null;
  return {
    url: siteUrl(path),
    ...(at && !Number.isNaN(at.getTime()) ? { lastModified: at } : {}),
    changeFrequency: "weekly",
    priority: 0.6,
  };
}

/** The sitemap's place entries; [] on any failure. `usable` says whether a
 *  slug is a place address (not a reserved route word). */
export async function placeSitemap(
  usable: (slug: string) => boolean,
): Promise<MetadataRoute.Sitemap> {
  try {
    const client = serverSupabase();
    const rank = await invokeEF<{ order?: unknown; places?: Card[] }>(
      client,
      "consumer-catalog-list",
      {
        lat: RANK_POINT.lat,
        lng: RANK_POINT.lng,
        rankMode: "popular",
      },
    );
    const order = Array.isArray(rank.order)
      ? rank.order.filter((id): id is string => typeof id === "string")
      : [];
    const cards = new Map<string, Card>();
    for (const c of rank.places ?? [])
      if (typeof c.id === "string") cards.set(c.id, c);
    const missing = order.filter((id) => !cards.has(id));
    for (let i = 0; i < missing.length; i += FILL_MAX) {
      const fill = missing.slice(i, i + FILL_MAX);
      const page = await invokeEF<{ places?: Card[] }>(
        client,
        "consumer-catalog-list",
        {
          lat: RANK_POINT.lat,
          lng: RANK_POINT.lng,
          rankMode: "popular",
          fill,
        },
      );
      for (const c of page.places ?? [])
        if (typeof c.id === "string") cards.set(c.id, c);
    }
    const seen = new Set<string>();
    const out: MetadataRoute.Sitemap = [];
    for (const id of order) {
      const card = cards.get(id);
      const e = card ? toEntry(card, usable) : null;
      if (!e || seen.has(e.url)) continue;
      seen.add(e.url);
      out.push(e);
    }
    return out;
  } catch (err) {
    console.error(
      "[sitemap] place entries skipped:",
      err instanceof Error ? err.message : err,
    );
    return [];
  }
}

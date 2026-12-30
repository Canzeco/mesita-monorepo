import type { MetadataRoute } from "next";

import { allPlaces, type ListedPlace } from "@/lib/all-places";
import { CITIES } from "@/lib/cities";
import { cityHref } from "@/lib/guide-address";
import { cityCounts, isListedCity } from "@/lib/guide-cities";
import { placeCanonicalPath } from "@/lib/place-jsonld";
import { siteUrl } from "@/lib/site";

// THE GUIDE'S CITIES AND EVERY PLACE PAGE IN THE SITEMAP (MESITA-6441,
// MESITA-8167). Both come from the one read of every place (lib/all-places.ts).
// A city enters with both its addresses, English and Spanish, once it has
// enough places. A place with no slug, or a slug that is a route word, is
// skipped. ANY failure returns [] and logs: the static sitemap must never break.

type Entry = MetadataRoute.Sitemap[number];

function placeEntry(
  place: ListedPlace,
  usable: (slug: string) => boolean,
): Entry | null {
  const path = placeCanonicalPath(place.slug);
  if (!path || !place.slug || !usable(place.slug)) return null;
  const at = place.enrichedAt ? new Date(place.enrichedAt) : null;
  return {
    url: siteUrl(path),
    ...(at && !Number.isNaN(at.getTime()) ? { lastModified: at } : {}),
    changeFrequency: "weekly",
    priority: 0.6,
  };
}

function cityEntries(places: ListedPlace[]): Entry[] {
  const counts = cityCounts(places);
  return CITIES.filter((c) => isListedCity(counts.get(c.id) ?? 0)).flatMap(
    (c) => {
      const en = siteUrl(cityHref(c.id, false));
      const es = siteUrl(cityHref(c.id, true));
      return [en, es].map((url) => ({
        url,
        changeFrequency: "daily" as const,
        priority: 0.9,
        alternates: { languages: { en, es, "x-default": en } },
      }));
    },
  );
}

/** The sitemap's city and place entries; [] on any failure. `usable` says
 *  whether a slug is a place address (not a reserved route word). */
export async function guideSitemap(
  usable: (slug: string) => boolean,
): Promise<MetadataRoute.Sitemap> {
  try {
    const { places } = await allPlaces();
    const seen = new Set<string>();
    const out = cityEntries(places);
    for (const place of places) {
      const e = placeEntry(place, usable);
      if (!e || seen.has(e.url)) continue;
      seen.add(e.url);
      out.push(e);
    }
    return out;
  } catch (err) {
    console.error(
      "[sitemap] city and place entries skipped:",
      err instanceof Error ? err.message : err,
    );
    return [];
  }
}

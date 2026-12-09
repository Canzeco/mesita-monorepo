import type { MetadataRoute } from "next";

import { guestWebOn } from "@/lib/guest-web";
import { toCanonicalPlaceHrefOrNull } from "@/lib/load-place";
import { placeSitemap } from "@/lib/sitemap-places";
import { staticSitemap } from "@/lib/sitemap-static";

// The site's map (MESITA-1888, MESITA-6441): the static pages
// (lib/sitemap-static.ts) and, with GUEST_WEB on, one /place/<slug> per
// place (lib/sitemap-places.ts), every URL on the bare https://mesita.ai.
// Rebuilt at most once a day; a failed place read leaves the static pages.
export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const guestWeb = guestWebOn();
  const places = guestWeb
    ? await placeSitemap((slug) => toCanonicalPlaceHrefOrNull(slug) !== null)
    : [];
  return [...staticSitemap({ guestWeb }), ...places];
}

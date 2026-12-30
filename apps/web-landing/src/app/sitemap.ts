import type { MetadataRoute } from "next";

import { guestWebOn } from "@/lib/guest-web";
import { toCanonicalPlaceHrefOrNull } from "@/lib/load-place";
import { guideSitemap } from "@/lib/sitemap-places";
import { staticSitemap } from "@/lib/sitemap-static";

// The site's map (MESITA-1888, MESITA-6441): the static pages
// (lib/sitemap-static.ts) and, with GUEST_WEB on, the Guide's cities and one
// /place/<slug> per place (lib/sitemap-places.ts), every URL on the bare
// https://mesita.ai. A failed read of the places leaves the static pages. The
// day below is a ceiling: that read is kept an hour, and the page with it.
export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const guestWeb = guestWebOn();
  const guide = guestWeb
    ? await guideSitemap((slug) => toCanonicalPlaceHrefOrNull(slug) !== null)
    : [];
  return [...staticSitemap({ guestWeb }), ...guide];
}

import type { MetadataRoute } from "next";

import { guestWebOn } from "@/lib/guest-web";
import { staticSitemap } from "@/lib/sitemap-static";

// The site's map (MESITA-1888, MESITA-6441): the static pages
// (lib/sitemap-static.ts), every URL on the bare https://mesita.ai.
export default function sitemap(): MetadataRoute.Sitemap {
  return staticSitemap({ guestWeb: guestWebOn() });
}

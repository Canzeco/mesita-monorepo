import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

// THE SITEMAP'S STATIC PAGES (MESITA-1888, MESITA-6441). One entry per page
// with a fixed address; place pages are added at request time by
// lib/sitemap-places.ts. legal-routes.test.ts asserts that the list with
// GUEST_WEB on and the page.tsx files under src/app are the same set, so a
// new page that never reaches the sitemap fails the test step.
//
// `lastModified` is a fixed date, the legal draft's own DRAFT_DATE (November
// 24, 2026): a build never re-dates a page that did not change, so bump it
// with the page's content.
//
// /business, /app, Home's lenses (/home/nearby and /home/popular, MESITA-6436;
// /home/social, MESITA-6440) and /search (MESITA-6438) are listed in both switch states: before launch
// an entry that 404s is harmless, and one list keeps the test honest.

const LAST_MODIFIED = new Date("2026-11-24");

type Entry = MetadataRoute.Sitemap[number];

const entry = (
  path: string,
  changeFrequency: Entry["changeFrequency"],
  priority: number,
): Entry => ({
  url: siteUrl(path),
  lastModified: LAST_MODIFIED,
  changeFrequency,
  priority,
});

/** The static entries, in sitemap order. `guestWeb` is the GUEST_WEB switch
 *  (lib/guest-web.ts). */
export function staticSitemap({
  guestWeb,
}: {
  guestWeb: boolean;
}): MetadataRoute.Sitemap {
  return [
    entry("/", guestWeb ? "daily" : "monthly", 1),
    entry("/business", "monthly", 0.8),
    entry("/create", "monthly", 0.6),
    entry("/home/nearby", "daily", 0.6),
    entry("/home/popular", "daily", 0.6),
    entry("/home/social", "daily", 0.4),
    entry("/search", "daily", 0.6),
    entry("/app", "monthly", 0.5),
    entry("/pricing", "monthly", 0.5),
    entry("/terms", "yearly", 0.3),
    entry("/privacy", "yearly", 0.3),
  ];
}

import type { MetadataRoute } from "next";

import { REFERRALS_OPEN } from "@/lib/referrals-open";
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
// The guest pages (/discover, /business-portal, /add, /referrals, /consumer-app,
// /investors and its subpages)
// are listed in both switch states: an entry that 404s while the switch is
// off is harmless, and one list keeps the test honest. `/` has no page of
// its own (proxy.ts sends it to /discover), so it is not listed.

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
    entry("/discover", guestWeb ? "daily" : "monthly", 1),
    entry("/business-portal", "monthly", 0.8),
    entry("/add", "monthly", 0.6),
    ...(REFERRALS_OPEN ? [entry("/referrals", "monthly", 0.6)] : []),
    entry("/consumer-app", "monthly", 0.5),
    entry("/investors", "monthly", 0.4),
    entry("/investors/thesis", "monthly", 0.4),
    entry("/investors/strategy", "monthly", 0.4),
    entry("/investors/questions", "monthly", 0.4),
    entry("/pricing", "monthly", 0.5),
    entry("/terms", "yearly", 0.3),
    entry("/privacy", "yearly", 0.3),
  ];
}

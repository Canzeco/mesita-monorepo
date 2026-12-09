import type { MetadataRoute } from "next";

// mesita.ai is the canonical host since MESITA-6434 (one app, one domain, so
// every shared link is a mesita.ai link) — layout.tsx `metadataBase` and
// robots.ts agree. landing.mesita.ai keeps answering: Stripe returns and the
// phone's terms links use it. `lastModified` is a fixed date, the legal draft's own
// DRAFT_DATE (November 24, 2026): a build never re-dates a page that did not
// change, so bump it with the page's content.
// One entry per static route; legal-routes.test.ts asserts this list and the
// page.tsx files under src/app are the same set, so a new route that never
// reaches the sitemap fails the build's test step rather than shipping unseen.
const HOST = "https://mesita.ai";
const LAST_MODIFIED = new Date("2026-11-24");

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: HOST,
      lastModified: LAST_MODIFIED,
      changeFrequency: "monthly",
      priority: 1,
    },
    {
      url: `${HOST}/terms`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${HOST}/privacy`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}

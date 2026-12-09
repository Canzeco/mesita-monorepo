import type { MetadataRoute } from "next";

// mesita.ai is the canonical host since MESITA-6434 (one app, one domain, so
// every shared link is a mesita.ai link) — layout.tsx `metadataBase` and
// robots.ts agree. landing.mesita.ai keeps answering: Stripe returns and the
// phone's terms links use it. `lastModified` is a fixed date, the legal draft's own
// DRAFT_DATE (November 24, 2026): a build never re-dates a page that did not
// change, so bump it with the page's content.
// /about and /app (the guest web, MESITA-6435), Home's lenses /home/nearby
// and /home/popular (MESITA-6436) and /search (MESITA-6438) are listed whether
// GUEST_WEB is on or off: before launch an entry that 404s is harmless, and one list keeps
// the test below honest in both states.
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
      url: `${HOST}/about`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${HOST}/home/nearby`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "daily",
      priority: 0.6,
    },
    {
      url: `${HOST}/home/popular`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "daily",
      priority: 0.6,
    },
    {
      url: `${HOST}/search`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "daily",
      priority: 0.6,
    },
    {
      url: `${HOST}/app`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${HOST}/home/social`,
      lastModified: LAST_MODIFIED,
      changeFrequency: "daily",
      priority: 0.4,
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

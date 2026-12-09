import type { MetadataRoute } from "next";

import { guestWebOn } from "@/lib/guest-web";
import { siteUrl } from "@/lib/site";

// WHAT A CRAWLER MAY READ (MESITA-6441). With GUEST_WEB on, the browse pages
// (Home, Search, a place, About, /app, the legal pages) are open, and every
// address only the phone app can serve is closed: a gift (/g/), the return
// from a hosted flow (/app/return), and the app's own roots from
// lib/app-return.ts GUEST_ROOTS except `place`, `search` and `home`
// (Home's lenses, MESITA-6436), which the web draws. /g/<token> and /app/return also send `X-Robots-Tag: noindex`
// (next.config.ts): a linked private address stays out of the index even if
// it is reached some other way. With the switch off, today's rules.
const APP_ONLY = [
  "/g/",
  // A Referrals link (MESITA-6283): one person's code, never indexed.
  "/r/",
  "/app/return",
  "/pay/",
  "/wallet/",
  "/me",
  "/reserve",
  "/reservation",
  "/reservations",
  "/saved",
  "/sign",
];

export default function robots(): MetadataRoute.Robots {
  const sitemap = siteUrl("/sitemap.xml");
  if (!guestWebOn()) return { rules: { userAgent: "*", allow: "/" }, sitemap };
  return { rules: { userAgent: "*", allow: "/", disallow: APP_ONLY }, sitemap };
}

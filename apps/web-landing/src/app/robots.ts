import type { MetadataRoute } from "next";

import { guestWebOn } from "@/lib/guest-web";
import { siteUrl } from "@/lib/site";

// WHAT A CRAWLER MAY READ (MESITA-6441). With GUEST_WEB on, the browse pages
// (Discover, a place, Add, /app, /business, the pricing and legal pages) are
// open, and every private or app-only address is closed: a gift (/g/), a
// referral code (/r/), the return from a hosted flow (/app/return), and the
// app's own roots from lib/app-return.ts GUEST_ROOTS except `place`,
// `search` and `home`, which the web draws. /g/, /r/ and /app/return also
// send `X-Robots-Tag: noindex` (next.config.ts): a linked private address
// stays out of the index even if it is reached some other way. With the
// switch off, everything is allowed.
const APP_ONLY = [
  "/g/",
  // A Referrals link (MESITA-6283): one person's code, never indexed.
  "/r/",
  // A guarantor's link (MESITA-7125): one person's key.
  "/guarantor/",
  "/app/return",
  "/pay/",
  "/wallet/",
  // `$` ends the address: a bare "/me" also closed /mesita (MESITA-8168).
  "/me$",
  "/me/",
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

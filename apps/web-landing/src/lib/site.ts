// THE SITE'S ONE HOST (MESITA-6434, MESITA-6441). Every public URL the
// sitemap, robots.txt, a canonical link or a place's structured data names is
// the bare https://mesita.ai, never www and never landing.mesita.ai, in both
// GUEST_WEB states: one app, one domain. layout.tsx's `metadataBase` says the
// same. landing.mesita.ai keeps answering (Stripe returns, the phone's terms
// links), but it is never the address Google is given.
export const SITE_URL = "https://mesita.ai";

/** The absolute URL of a path on the site ("/" is the bare host). */
export function siteUrl(path: string): string {
  return path === "/" || path === "" ? SITE_URL : `${SITE_URL}${path}`;
}

// The hosts Mesita's image optimiser serves (MESITA-5973). Each web app's
// next.config.ts reads IMAGE_REMOTE_PATTERNS, so /_next/image refuses (400)
// every other origin and is never an open proxy. A photo from any other host
// (a scraped place site, Instagram, a partner CDN) still draws: SizedImage
// marks it unoptimized, so the browser fetches it straight from its source.
// No imports: next.config.ts loads this file before the app is built.

type RemotePattern = {
  protocol: "https";
  hostname: string;
  pathname?: string;
};

/** Mesita's own storage and Google Places photos, nothing else. */
export const IMAGE_REMOTE_PATTERNS: RemotePattern[] = [
  {
    protocol: "https",
    hostname: "yjalywfzdelacdzccpgb.supabase.co",
    pathname: "/storage/v1/object/public/**",
  },
  { protocol: "https", hostname: "lh3.googleusercontent.com" },
  { protocol: "https", hostname: "maps.googleapis.com" },
];

/**
 * May next/image optimise this src? A same-origin path (`/auth/x.jpg`) and an
 * https URL a pattern above names: yes. Anything else draws unoptimized.
 */
export function canOptimizeImage(src: string): boolean {
  if (src.startsWith("/") && !src.startsWith("//")) return true;
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  return IMAGE_REMOTE_PATTERNS.some(
    (p) =>
      url.protocol === `${p.protocol}:` &&
      url.hostname === p.hostname &&
      url.port === "" &&
      (!p.pathname || url.pathname.startsWith(p.pathname.replace(/\*\*$/, ""))),
  );
}

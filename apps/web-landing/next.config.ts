import path from "node:path";
import type { NextConfig } from "next";
import { HTML_LIMITED_BOT_UA_RE } from "next/dist/shared/lib/router/utils/html-bots";

import { IMAGE_REMOTE_PATTERNS } from "@mesita/place-profile/image-hosts";

const appDir = __dirname;
const repoRoot = path.resolve(appDir, "../..");

// Absolute aliases become `./vercel/path0/...` once turbopack.root is the
// repo. Paths are relative to that root so the server build can resolve them
// (the same wiring as apps/web-business).
function packageAlias(name: string): string {
  const relative = path
    .relative(repoRoot, path.join(appDir, "node_modules", name))
    .split(path.sep)
    .join("/");
  return `./${relative}`;
}

// The one Supabase project (docs/operations/environment.md). The guest web reads
// it with the publishable key only (MESITA-6434); the CSP names its origin
// and nothing wider.
const SUPABASE_ORIGIN = new URL(
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://yjalywfzdelacdzccpgb.supabase.co",
).origin;

// Security headers on every response (MESITA-5970), the full policy enforced.
// The page may only be framed by itself. It talks to the
// Supabase project for the guest reads (MESITA-6434).
// Scripts keep 'unsafe-inline': there is no per-request nonce for Next's
// inline bootstrap. Home's pin step (MESITA-6436) and Search (MESITA-6438)
// load the Maps JavaScript API: its loader and tile and metadata calls come
// from maps.googleapis.com, its modules from maps.gstatic.com, its fonts and
// stylesheet from Google's font hosts; the tiles are images, which `https:`
// already allows, and its blob: workers are allowed below. The map draws
// raster Markers with JSON styles and no mapId, so nothing wider is named.
// Enforced, so a missing origin blanks the map: check the browser console
// after the switch is on.
const MAPS_ORIGIN = "https://maps.googleapis.com";
const MAPS_STATIC = "https://maps.gstatic.com";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${MAPS_ORIGIN} ${MAPS_STATIC}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src 'self' ${SUPABASE_ORIGIN} ${MAPS_ORIGIN}`,
  // A place's menu (MESITA-6437): pdf.js runs its worker from this site (a
  // blob: in some browsers), and a Drive or Docs menu is Google's own
  // /preview frame. A PDF menu is read from Mesita's storage (the Supabase
  // origin above); one on any other host falls back to "open in a new tab".
  // The Overview's Location box is Google's maps embed (MESITA-6456), from
  // maps.google.com or www.google.com/maps, as web-business allows.
  "worker-src 'self' blob:",
  "frame-src https://drive.google.com https://docs.google.com https://maps.google.com https://www.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

// The app-only guest roots the [...path] page answers (lib/app-return.ts
// GUEST_ROOTS without the pages the web draws itself).
const GUEST_LINK_ROOTS = ["pay", "wallet", "me", "reserve", "reservation", "reservations", "saved", "sign"];
const NOINDEX = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];

const nextConfig: NextConfig = {
  agentRules: false,
  // GOOGLE READS THE TITLE, THE CANONICAL AND `noindex` IN <head>
  // (MESITA-8167): Next streams them after the page to a browser, and keeps
  // them first only for its own list of crawlers, which leaves Googlebot out.
  htmlLimitedBots: new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|Googlebot`, "i"),
  // Old guest addresses land on today's in one permanent hop (308), query
  // kept (MESITA-6614, MESITA-7297). `/`, /search and /home are proxy.ts's.
  // /app is the page alone: /app/return is a route of its own.
  async redirects() {
    return [
      { source: "/app", destination: "/consumer-app", permanent: true },
      { source: "/consumers", destination: "/consumer-app", permanent: true },
      // The three pages became sections of /mesita (MESITA-8123), Business of
      // /products (MESITA-8156). A 307: a
      // browser keeps a 308 for good, and these may have pages again.
      { source: "/about", destination: "/mesita", permanent: false },
      ...["/business", "/businesses", "/business-portal"].map((source) => ({
        source,
        destination: "/products#business",
        permanent: false,
      })),
      { source: "/investors", destination: "/mesita#investors", permanent: false },
      { source: "/investors/strategy", destination: "/investors/thesis", permanent: false },
      { source: "/investors/questions", destination: "/mesita#questions", permanent: false },
      // The Guide has a Spanish address per city, none of its own (MESITA-8167).
      { source: "/es/discover", destination: "/discover", permanent: false },
      // Create became Add (MESITA-6890).
      { source: "/create", destination: "/add", permanent: true },
      // Referrals is gone (MESITA-8157): its old addresses open Add a place.
      ...["/r/:path*", "/referrals", "/me/partners", "/me/referrals"].map((source) => ({
        source,
        destination: "/add",
        permanent: false,
      })),
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // A gift link's address carries its key (MESITA-6439): never cached,
      // never sent on as a Referer. After the general rule, so it wins.
      {
        source: "/g/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
      // So does a guarantor's link (MESITA-7125).
      {
        source: "/guarantor/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
          ...NOINDEX,
        ],
      },
      // The other old guest addresses can carry a key too (/pay/join/<token>):
      // the [...path] page that answers them with GUEST_WEB on sends no
      // Referer, as the route handler it replaced did.
      ...GUEST_LINK_ROOTS.map((root) => ({
        source: `/${root}/:path*`,
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      })),
      // Private addresses never enter a search index (MESITA-6441): a gift
      // link and the return from a hosted flow. Both switch states.
      { source: "/g/:path*", headers: NOINDEX },
      { source: "/app/return", headers: NOINDEX },
      // A place's printed QR (MESITA-8190): its page to index is /place/<slug>.
      { source: "/w/:path*", headers: NOINDEX },
    ];
  },
  // The guest web draws the phone app's place screen (MESITA-6431).
  transpilePackages: ["@mesita/place-profile"],
  images: {
    // Only Mesita's own image hosts (MESITA-5973); any other photo draws
    // unoptimized, so /_next/image is no open proxy.
    remotePatterns: IMAGE_REMOTE_PATTERNS,
  },
  // Turbopack refuses packages/place-profile unless the root includes it.
  // Aliases keep this app's own React and Next.
  turbopack: {
    root: repoRoot,
    resolveAlias: {
      react: packageAlias("react"),
      "react-dom": packageAlias("react-dom"),
      next: packageAlias("next"),
      "lucide-react": packageAlias("lucide-react"),
      clsx: packageAlias("clsx"),
      "tailwind-merge": packageAlias("tailwind-merge"),
    },
  },
};

export default nextConfig;

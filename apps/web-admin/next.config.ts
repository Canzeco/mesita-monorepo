import path from "node:path";
import type { NextConfig } from "next";

import { IMAGE_REMOTE_PATTERNS } from "@mesita/place-profile/image-hosts";

const appDir = __dirname;
const repoRoot = path.resolve(appDir, "../..");

// Absolute aliases become `./vercel/path0/...` once turbopack.root is the
// repo. Paths are relative to that root so the server build can resolve them.
function packageAlias(name: string): string {
  const relative = path
    .relative(repoRoot, path.join(appDir, "node_modules", name))
    .split(path.sep)
    .join("/");
  return `./${relative}`;
}

// Security headers on every response (MESITA-5970), the full policy enforced.
// The console is never framed. Origins: Supabase (auth,
// Edge Functions, Realtime), photos from any HTTPS host, the place profile's
// Google Maps embed, and the Maps JavaScript API on Manage multiple's map
// (Google's published CSP list: scripts, tiles, fonts and a blob: worker).
// Scripts keep 'unsafe-inline': Next's inline bootstrap needs it without
// per-request nonces, and nonces would make every page dynamic.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' blob: https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.ggpht.com https://*.googleusercontent.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.googleapis.com https://*.google.com https://*.gstatic.com data: blob:",
  "frame-src https://*.google.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

const nextConfig: NextConfig = {
  agentRules: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  transpilePackages: ["@mesita/place-profile"],
  images: {
    // Only Mesita's own image hosts (MESITA-5973); any other photo draws
    // unoptimized, so /_next/image is no open proxy.
    remotePatterns: IMAGE_REMOTE_PATTERNS,
  },
  // Tailwind reads packages/place-profile. Turbopack refuses that tree unless
  // the root includes it. Aliases keep this app's own React and Next.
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
  async redirects() {
    // Discovery is ONE page (MESITA-2327). Every old subpage URL
    // lands on it in one hop so bookmarks keep working.
    const retired = [
      "/filters-config/modes",
      "/filters-config/signals",
      "/filters-config/sources",
      "/filters-config/matrix",
      "/filters-config/modules",
      "/filters-config/catalog",
      "/filters-config/chat",
    ];
    return [
      // The Capabilities switches are gone (MESITA-8177).
      { source: "/capabilities", destination: "/manage-multiple", permanent: false },
      // Commerces and Stripes are one page, Partners (MESITA-8171).
      // Neither had a tab or a filter in its address.
      { source: "/commerces", destination: "/partner-accounts", permanent: false },
      { source: "/stripes", destination: "/partner-accounts", permanent: false },
      // The empty landing page is gone (MESITA-3261); old bookmarks still land.
      { source: "/central", destination: "/manage-multiple", permanent: false },
      // Tickets is every place's activity (MESITA-7412): money issues and
      // refunds went to Refunds, and reservations
      // are one of its lists. The old addresses land.
      { source: "/money-issues", destination: "/issues#money-issues", permanent: false },
      { source: "/money-issues/:path*", destination: "/issues#money-issues", permanent: false },
      { source: "/payouts/refunds", destination: "/refunds", permanent: false },
      { source: "/issues", has: [{ type: "query", key: "tab", value: "refunds" }], destination: "/refunds", permanent: false },
      { source: "/tickets", has: [{ type: "query", key: "tab", value: "refunds" }], destination: "/refunds", permanent: false },
      // A voucher's ticket opens on its own list; the query travels along.
      { source: "/sales", has: [{ type: "query", key: "ticket" }], destination: "/tickets?tab=vouchers", permanent: false },
      {
        source: "/tickets",
        has: [{ type: "query", key: "ticket" }],
        missing: [{ type: "query", key: "tab", value: "vouchers" }],
        destination: "/tickets?tab=vouchers",
        permanent: false,
      },
      { source: "/logs", has: [{ type: "query", key: "tab", value: "sales" }], destination: "/sales", permanent: false },
      { source: "/logs", has: [{ type: "query", key: "tab", value: "refunds" }], destination: "/refunds", permanent: false },
      { source: "/manage-reservations", destination: "/tickets?tab=reservations", permanent: false },
      // Offers and Pricing are one page (MESITA-6873), the rail's Pricing. Credits
      // Limit went to Credit Lines' All places tab (MESITA-5409).
      { source: "/payments-config/credits-limit", destination: "/credit-lines?tab=all", permanent: false },
      { source: "/payments-config", destination: "/payments", permanent: false },
      { source: "/payments-config/:path*", destination: "/payments", permanent: false },
      // Settings › Places is one page (MESITA-7366): its four tabs' addresses
      // land on their section.
      { source: "/models-config", destination: "/families#s-models", permanent: false },
      { source: "/enricher-config/uprich", destination: "/families#s-updation", permanent: false },
      { source: "/enricher-config", destination: "/families#s-creation", permanent: false },
      { source: "/enricher-config/:path*", destination: "/families#s-creation", permanent: false },
      { source: "/edition-config", destination: "/families#s-edition", permanent: false },
      { source: "/pricing", destination: "/payments", permanent: false },
      { source: "/pricing/:path*", destination: "/payments", permanent: false },
      ...retired.flatMap((source) => [
        { source, destination: "/filters-config", permanent: false },
        { source: `${source}/:path*`, destination: "/filters-config", permanent: false },
      ]),
    ];
  },
};

export default nextConfig;

import path from "node:path";
import type { NextConfig } from "next";

import { IMAGE_REMOTE_PATTERNS } from "@mesita/place-profile/image-hosts";

import {
  LEGACY_REDIRECTS,
  SURFACE_PREFIX_REDIRECTS,
} from "./src/lib/legacy-redirects";
import { GIFT_SHORT_REDIRECTS } from "./src/lib/gift-short-link";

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

// Identity of THIS build, baked into the client bundle. Vercel sets
// VERCEL_GIT_COMMIT_SHA at build time; locally it's "dev". The DeploymentWatcher
// compares this against the live /api/version to detect a newer production
// build and self-refresh (defeats deployment skew — stale JS in an open tab).
const buildSha =
  process.env.VERCEL_GIT_COMMIT_SHA ??
  process.env.NEXT_PUBLIC_BUILD_SHA ??
  "dev";

// Security headers on every response (MESITA-5970). Pages may only be framed
// by this app. The full policy is report-only until a follow-up issue
// enforces it: Supabase (auth, Edge Functions, Realtime), photos from any
// HTTPS host, the Google Maps embed, and menus, which come from any HTTPS
// host (a Drive preview frame, or a PDF that pdf.js fetches and renders with
// its worker from this build). Stripe.js loads from js.stripe.com for adding
// a card and paying ahead (AddCardSheet, lib/api/tab.ts), runs its Payment
// Element in Stripe frames and calls api.stripe.com; Checkout is a redirect.
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://js.stripe.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.stripe.com https: wss://*.supabase.co",
  "frame-src 'self' https://js.stripe.com https://hooks.stripe.com https: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
];

const nextConfig: NextConfig = {
  agentRules: false,
  transpilePackages: ["@mesita/place-profile"],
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
  env: {
    NEXT_PUBLIC_BUILD_SHA: buildSha,
  },
  experimental: {
    // THE ROUTER KEEPS WHAT IT HAS SHOWN (MESITA-3013). Next 15+ defaults
    // `dynamic` to 0 s, so every tap back to a tab you just left went to the
    // server again (Vercel in Oregon → Supabase) before the screen moved.
    // Five minutes: a tab you came from paints from the client cache, and
    // each screen's own data still revalidates in the client.
    staleTimes: { dynamic: 300, static: 300 },
  },
  images: {
    // Only Mesita's own image hosts (MESITA-5973). A photo from a scraped
    // place site or a partner CDN draws unoptimized (SizedImage), so
    // /_next/image is no open proxy.
    remotePatterns: IMAGE_REMOTE_PATTERNS,
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // The legacy table lives in src/lib/legacy-redirects.ts. The retired /web
  // and /mob prefixes (MESITA-3013) 308 to the bare path after it.
  async redirects() {
    // A gift's short link (MESITA-4390) after them: src/lib/gift-short-link.ts.
    return [...LEGACY_REDIRECTS, ...SURFACE_PREFIX_REDIRECTS, ...GIFT_SHORT_REDIRECTS];
  },
};

export default nextConfig;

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

// Old addresses, each in one hop (MESITA-3141). 307s: the console moves fast,
// so nothing here is cached as permanent. The query string rides along.
// /places/<id>/preview stays: web-admin links it.
const REDIRECTS: Array<{ source: string; destination: string }> = [
  // The phone's More page and Products left with the menu (MESITA-3117, 3128).
  { source: "/more", destination: "/places" },
  { source: "/products", destination: "/places" },
  // Settings, Payments, Prepayments and Rewards are a place's (MESITA-3120, 3136).
  { source: "/settings", destination: "/places" },
  { source: "/payments", destination: "/places" },
  { source: "/prepayments", destination: "/places" },
  { source: "/rewards", destination: "/places" },
  // The claim search is the head of Places (MESITA-3126); /claim/<id> stays.
  { source: "/claim", destination: "/places" },
  // One place: its index, and the views that folded (MESITA-3136).
  { source: "/places/:id", destination: "/places/:id/profile" },
  // Billing folded into Premier (MESITA-3620); old Checkout returns ride along.
  { source: "/places/:id/billing", destination: "/places/:id/premier" },
  // General is gone (MESITA-7443): its switches are Profile › Settings.
  { source: "/places/:id/general", destination: "/places/:id/profile#reservations" },
  { source: "/places/:id/reservations", destination: "/places/:id/profile#reservations" },
  // Settings is Team · Place · Developers (MESITA-7660): alone, and Team's old address, open Team.
  { source: "/places/:id/settings", destination: "/places/:id/settings/team" },
  { source: "/places/:id/team", destination: "/places/:id/settings/team" },
  // Developers is a page of Settings (MESITA-8255).
  { source: "/places/:id/developers", destination: "/places/:id/settings/developers" },
  // Ending the account moved from Payments to Settings (MESITA-7751).
  { source: "/places/:id/payments/terminate", destination: "/places/:id/settings/terminate" },
  // All products and its older names are gone (MESITA-7236). Payments is a
  // page again (MESITA-3296).
  { source: "/places/:id/all", destination: "/places/:id/profile" },
  { source: "/places/:id/future", destination: "/places/:id/profile" },
  { source: "/places/:id/products", destination: "/places/:id/profile" },
  { source: "/places/:id/soon", destination: "/places/:id/profile" },
  // Loyalty is gone (MESITA-8190): its QR sheet is Partner's, its list of
  // stamps was on Bills, and the rest opens Partner.
  { source: "/places/:id/rewards/qr", destination: "/places/:id/payments/qr" },
  { source: "/places/:id/rewards/:view*", destination: "/places/:id/payments" },
  { source: "/places/:id/activity/rewards", destination: "/places/:id/activity/bills" },
  // Discounts left with the discount product (MESITA-3299): money is
  // Payments. Bills is a live page again (MESITA-3301).
  { source: "/places/:id/discounts", destination: "/places/:id/payments" },
  // Transactions became Money (Pato, MESITA-3308).
  { source: "/places/:id/transactions", destination: "/places/:id/activity/money" },
  // Activity is one page with sub-pages (MESITA-7147): each old address opens
  // its sub-page, and /activity alone the first one.
  { source: "/places/:id/activity", destination: "/places/:id/activity/customers" },
  { source: "/places/:id/:tab(customers|views|likes|bills|vouchers|gifts|money|payouts)", destination: "/places/:id/activity/:tab" },
  // Visits is Bills (MESITA-7750); ?id=, ?customer= and ?period= ride along.
  { source: "/places/:id/visits", destination: "/places/:id/activity/bills" },
  { source: "/places/:id/activity/visits", destination: "/places/:id/activity/bills" },
  // Bids are gone (MESITA-8242): their old addresses open Vouchers.
  { source: "/places/:id/:old(bids|past-bids)", destination: "/places/:id/activity/vouchers" },
  { source: "/places/:id/activity/past-bids", destination: "/places/:id/activity/vouchers" },
  { source: "/places/:id/preview", destination: "/places/:id/profile" },
  // Admin, never "internal", and only a place's (Pato, MESITA-3143: "its
  // only admin, and only at the place level"): the cross-place Claim
  // requests page is gone.
  { source: "/internal", destination: "/places" },
  { source: "/admin", destination: "/places" },
  { source: "/places/:id/internal", destination: "/places/:id/admin" },
  // Instagram Stories are gone (MESITA-4766): the old Monitor page sends the
  // owner to Offers.
  { source: "/places/:id/stories", destination: "/places/:id/payments" },
];

// This build's identity, baked into the client bundle; DeploymentWatcher
// compares it with the live /api/version (MESITA-3181).
const buildSha = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.NEXT_PUBLIC_BUILD_SHA ?? "dev";

// Security headers on every response (MESITA-5970), the full policy enforced.
// The console is never framed. Origins: Supabase (auth,
// Edge Functions, Realtime), photos from any HTTPS host, and the Google Maps
// embeds (Profile and the place profile preview). Scripts keep
// 'unsafe-inline': Next's inline bootstrap needs it without per-request
// nonces, and nonces would make every page dynamic.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "frame-src https://maps.google.com https://www.google.com",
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
  env: {
    NEXT_PUBLIC_BUILD_SHA: buildSha,
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  async redirects() {
    return REDIRECTS.map((r) => ({ ...r, permanent: false }));
  },
  // Profile's photo upload goes through a server action (MESITA-3504); the
  // browser shrinks it to 2048px JPEG first. Vercel's own cap is 4.5 MB.
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
  transpilePackages: ["@mesita/place-profile"],
  images: {
    // Only Mesita's own image hosts (MESITA-5973); any other photo draws
    // unoptimized, so /_next/image is no open proxy.
    remotePatterns: IMAGE_REMOTE_PATTERNS,
  },
  // Tailwind reads packages/place-profile (the Preview tab). Turbopack refuses
  // that tree unless the root includes it. Aliases keep this app's own React
  // and Next.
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

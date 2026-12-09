import path from "node:path";
import type { NextConfig } from "next";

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

// The one Supabase project (Docs › Apps › Environment). The guest web reads
// it with the publishable key only (MESITA-6434); the CSP names its origin
// and nothing wider.
const SUPABASE_ORIGIN = new URL(
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://yjalywfzdelacdzccpgb.supabase.co",
).origin;

// Security headers on every response (MESITA-5970), the full policy enforced
// since MESITA-6059. The page may only be framed by itself. It talks to one
// other origin, the Supabase project, for the guest reads (MESITA-6434).
// Scripts keep 'unsafe-inline': there is no per-request nonce for Next's
// inline bootstrap.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${SUPABASE_ORIGIN}`,
  "frame-src 'none'",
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
const GUEST_LINK_ROOTS = ["pay", "wallet", "me", "reserve", "reservation", "reservations", "saved", "sign", "home"];

const nextConfig: NextConfig = {
  agentRules: false,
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
      // The other old guest addresses can carry a key too (/pay/join/<token>):
      // the [...path] page that answers them with GUEST_WEB on sends no
      // Referer, as the route handler it replaced did.
      ...GUEST_LINK_ROOTS.map((root) => ({
        source: `/${root}/:path*`,
        headers: [{ key: "Referrer-Policy", value: "no-referrer" }],
      })),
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

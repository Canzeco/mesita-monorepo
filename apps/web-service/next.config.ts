import path from "node:path";
import type { NextConfig } from "next";

// The pages import plain modules from packages/place-profile's lib/ (the
// money format, the test band's words, the ticket catalog), so the build
// transpiles that package and Turbopack's root is the repo.
const repoRoot = path.resolve(__dirname, "../..");

// Security headers on every response, the policy enforced. The page may only be framed by itself; it reads Edge
// Functions and Realtime on Supabase. Scripts keep 'unsafe-inline': Next's
// inline bootstrap needs it without per-request nonces.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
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

// A card's address carries its code, which counts a visit: it is never sent on
// as a referrer and never kept.
const CARD_HEADERS = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Cache-Control", value: "no-store" },
];

const nextConfig: NextConfig = {
  agentRules: false,
  transpilePackages: ["@mesita/place-profile"],
  turbopack: { root: repoRoot },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/card/:path*", headers: CARD_HEADERS },
    ];
  },
};

export default nextConfig;

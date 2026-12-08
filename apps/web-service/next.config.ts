import path from "node:path";
import type { NextConfig } from "next";

// The proof page (MESITA-3304) imports two plain modules from
// packages/place-profile (the test band's words and the money format), so
// the build transpiles that package and Turbopack's root is the repo.
const repoRoot = path.resolve(__dirname, "../..");

// Security headers on every response (MESITA-5970), the full policy enforced
// since MESITA-6059. The page may only be framed by itself; it reads Edge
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

const nextConfig: NextConfig = {
  agentRules: false,
  transpilePackages: ["@mesita/place-profile"],
  turbopack: { root: repoRoot },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;

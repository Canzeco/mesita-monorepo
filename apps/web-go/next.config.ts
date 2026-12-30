import path from "node:path";
import type { NextConfig } from "next";

// The site imports plain modules from packages/place-profile's lib/, so the
// build transpiles that package and Turbopack's root is the repo.
const repoRoot = path.resolve(__dirname, "../..");

// Security headers on every response. The browser talks to this site alone;
// its server calls the Edge Functions. Scripts keep 'unsafe-inline': Next's
// inline bootstrap needs it without per-request nonces.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  // Stripe: with no script, the pay button's form is sent on to its page.
  "form-action 'self' https://checkout.stripe.com",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin" },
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

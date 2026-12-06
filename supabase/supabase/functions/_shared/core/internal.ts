// Shared helpers for EF→EF hops: authenticating internal callers and invoking
// internal endpoints (the list below) from product EFs and from each other.
//
// Background: product / vendor callers authenticate end users or vendors via
// these LIVE folder prefixes (code is SoT; Notion closed-set may lag):
//   admin-web · consumer-web · eleven-a1 · eleven-a2 ·
//   eleven-a3 · eleven-a4 · eleven-agent
// (MESITA-2090 retired business-web, validate-web, consumer-mcp, gift-web and
// the Stripe webhook with the MVP First Stage cut, and MESITA-2128 the last
// staff-web one.) The product agent
// Reservationist runs as eleven-* mid-call tools — there is no
// `reservationist-agent` folder prefix.
// Internal endpoints are reusable services with no end-user session — they
// exist so multiple product callers can share expensive pipelines without
// duplicating hundreds of lines per product EF. Default modularization is
// still in-process `_shared/` imports; use an EF hop only when it earns its
// cost (async ack, separate deploy boundary, cron claim). Every internal
// endpoint runs requireInternalCaller, and internal-callers.test.ts holds
// this list to the code and to verify_jwt = true:
//   admin-families-repick
//   cron-bills-sweep
//   cron-wallet-reconcile
//   cron-instagram-token-refresh
//   cron-reservations-retry
//   cron-wallet-settle
//   cron-partner-transfers-sync
//   cron-place-creates-sync
//   cron-premier-sync
//   internal-places-deep-update
//   internal-places-discover
//   internal-memo-config-get
//   internal-reservation-call-place
//   internal-agent-enrich-start
//   internal-smoke-enrich-start
//   internal-foursquare-sync
//   internal-reservationist-sync
// internal-enricher-place-write and internal-enricher-sources-sync are not on
// it: Render calls them with ENRICH_WRITE_KEY on verify_jwt = false, so this
// role check must never guard them (see the invariant below).
// admin-families-repick is the one admin EF on the list: it takes a
// super-admin JWT OR a service-role bearer, so the agent can run the families
// eval and re-pick without Pato's OTP sign-in (MESITA-4238).
//
// Wire protocol:
//   1. The caller sends `Authorization: Bearer <service_role JWT or
//      sb_secret_…>` and `X-Internal-Caller: <its EF name>` to the
//      internal endpoint.
//   2. The internal endpoint has `verify_jwt = true` in supabase/config.toml,
//      so Supabase's gateway VERIFIES THE JWT SIGNATURE before the function
//      runs — a forged/unsigned token never reaches our code.
//   3. Inside the internal endpoint, `requireInternalCaller(req, env)` decodes
//      the (already-signature-verified) JWT and requires `role === 'service_role'`.
//      Anything else gets a 403.
//
// This decouples internal auth from the *exact* SUPABASE_SERVICE_ROLE_KEY
// string: any correctly-signed token bearing role=service_role passes, so
// key rotation no longer requires a lockstep redeploy of every EF.
//
// ⚠️ SAFETY INVARIANT — READ BEFORE REUSING requireInternalCaller ⚠️
// This role-claim check is safe ONLY because every EF that calls it is
// `verify_jwt = true`. Under verify_jwt=true the Supabase gateway validates
// the JWT signature (against the project's JWT secret) BEFORE the function
// runs, so by the time we decode the payload here it is already authentic.
// It MUST NEVER be used on a `verify_jwt = false` EF: there the gateway does
// no verification, and an attacker could hand-craft an UNSIGNED JWT whose
// payload literally says {"role":"service_role"} — this function would decode
// it and wave it through. verify_jwt=true is the load-bearing half of the
// check; the decode below trusts, it does not verify.

import type { EFEnv } from "./auth.ts";
import { json } from "./http.ts";
import { timingSafeEqual } from "./timing-safe-equal.ts";

// An internal hop that has not answered by now is a failed hop: the caller
// gets { ok:false, status:0, error:"timeout" } instead of waiting on the
// Edge Function's own wall clock.
const INTERNAL_CALL_TIMEOUT_MS = 55_000;

// Base64url-decode + JSON.parse the JWT payload (middle segment). Returns null
// on any malformed input — callers treat null as "reject". We do NOT verify the
// signature here; the gateway already did (see the invariant above).
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    let b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4 !== 0) b64 += "=";
    const json = new TextDecoder().decode(
      Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)),
    );
    const payload = JSON.parse(json);
    return (payload && typeof payload === "object") ? payload : null;
  } catch {
    return null;
  }
}

// Verifies that a request was made by another EF (or the pg_cron poller) with a
// service-role credential. Use this at the top of every internal endpoint
// (the list above) — and ONLY on EFs that are `verify_jwt = true` (see the
// invariant above).
//
// Two accepted bearer shapes (the platform migrated EF env to the NEW API
// keys on 2026-07-05, so both circulate):
//   1. Legacy service_role JWT — gateway-verified signature; we decode the
//      payload and require role === 'service_role'. (Vault scheduler
//      secret, dashboard key.)
//   2. New secret API key (sb_secret_…) — this is what the platform now
//      injects as SUPABASE_SERVICE_ROLE_KEY into EF env, so it's what
//      invokeInternalCaller sends. Not a JWT, so no payload to check;
//      instead we constant-time compare against our own env.serviceKey
//      (both sides read the same injected secret). The publishable key
//      (sb_publishable_…) never matches.
export function requireInternalCaller(
  req: Request,
  env: EFEnv,
):
  | { ok: true; callerName: string }
  | { ok: false; response: Response } {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return {
      ok: false,
      response: json({ ok: false, error: "Internal call requires bearer" }, 401),
    };
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const payload = decodeJwtPayload(token);
  // A JWT bearer must say role service_role and not be expired. When our own
  // service key is itself a JWT (a legacy deploy), the bearer must be exactly
  // that key, compared in constant time. When it is an sb_secret key the
  // legacy service_role JWT (the Vault scheduler secret) cannot be compared,
  // so the gateway's signature check (verify_jwt = true) is what makes the
  // payload authentic. A JWT whose role is not service_role is never
  // compared against serviceKey, and never passes.
  const keyIsJwt = env.serviceKey.split(".").length === 3;
  const notExpired = typeof payload?.exp !== "number" || payload.exp * 1000 > Date.now();
  const jwtOk = !!payload && payload.role === "service_role" && notExpired &&
    (!keyIsJwt || timingSafeEqual(token, env.serviceKey));
  const secretKeyOk = !payload && timingSafeEqual(token, env.serviceKey);
  if (!jwtOk && !secretKeyOk) {
    return {
      ok: false,
      response: json({ ok: false, error: "Internal call rejected" }, 403),
    };
  }
  const callerName = (req.headers.get("X-Internal-Caller") ?? "unknown").slice(0, 64);
  return { ok: true, callerName };
}

// Invokes an internal endpoint (the list at the top) from a product caller or
// from another internal endpoint. Returns the parsed body verbatim — the
// internal endpoint's response shape is the caller's response shape minus
// auth/shaping.
//
// We use the gateway URL (env.url + "/functions/v1/<name>") directly
// instead of supabase-js's functions.invoke so we can pass through arbitrary
// headers without supabase-js layering its own auth on top.
export async function invokeInternalCaller<T = unknown>(
  env: EFEnv,
  callerName: string, // who the product caller is, e.g. "consumer-reservation-create"
  internalName: string, // who we're calling, e.g. "internal-reservation-call-place"
  body: unknown,
): Promise<
  | { ok: true; data: T }
  | { ok: false; error: string; status: number }
> {
  const url = `${env.url}/functions/v1/${internalName}`;
  let r: Response;
  try {
    r = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.serviceKey}`,
        "Content-Type": "application/json",
        "X-Internal-Caller": callerName,
      },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(INTERNAL_CALL_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      return { ok: false, error: "timeout", status: 0 };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : `network error calling ${internalName}`,
      status: 0,
    };
  }
  let parsed: unknown;
  try {
    parsed = await r.json();
  } catch {
    return {
      ok: false,
      error: `${internalName} returned non-JSON (HTTP ${r.status})`,
      status: r.status,
    };
  }
  if (!r.ok) {
    const msg =
      (parsed as { error?: string } | null)?.error ??
      `${internalName} returned HTTP ${r.status}`;
    return { ok: false, error: msg, status: r.status };
  }
  return { ok: true, data: parsed as T };
}

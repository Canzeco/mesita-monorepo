// Auth helpers shared by every Edge Function: env, the bearer's user, and
// the service-role and anon clients. The doors that compose them, one per
// caller, are in request.ts.

import {
  createClient,
  type SupabaseClient,
  type User,
} from "jsr:@supabase/supabase-js@2";
import { json } from "./http.ts";

// ─── Env ────────────────────────────────────────────────────────────

export type EFEnv = {
  url: string;
  anonKey: string;
  serviceKey: string;
};

export function readEFEnv():
  | { ok: true; env: EFEnv }
  | { ok: false; response: Response } {
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) {
    return {
      ok: false,
      response: json({ ok: false, error: "Server misconfigured" }, 500),
    };
  }
  return { ok: true, env: { url, anonKey, serviceKey } };
}

// Lighter variant for PUBLIC read endpoints that only need the anon key
// (RLS-restricted reads, no service-role writes, no internal invokes).
// Avoids 500ing on a missing SERVICE_ROLE_KEY that the handler never uses.
export type AnonEnv = { url: string; anonKey: string };

export function readAnonEnv():
  | { ok: true; env: AnonEnv }
  | { ok: false; response: Response } {
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anonKey) {
    return {
      ok: false,
      response: json({ ok: false, error: "Server misconfigured" }, 500),
    };
  }
  return { ok: true, env: { url, anonKey } };
}

// ─── User auth ──────────────────────────────────────────────────────

export type AuthedUser = {
  id: string;
  email: string | null;
  emailLower: string | null;
  phone: string | null;
  // The underlying Supabase user object — never null on the success
  // path because getAuthedUser bails before returning if data.user is
  // missing.
  raw: User;
};

// Shared shaping so getAuthedUser and getOptionalAuthedUser stay in lockstep.
// Auth hands a Google or email session `phone: ""` (and a phone session
// `email: ""`), so a blank is null here: every EF sees null, never "" (a ""
// written to consumers.phone reads as a number that isn't one, MESITA-3777).
export function shapeAuthedUser(raw: User): AuthedUser {
  const email = raw.email || null;
  return {
    id: raw.id,
    email,
    emailLower: email?.toLowerCase() ?? null,
    phone: raw.phone || null,
    raw,
  };
}

/** The token after `Bearer `, trimmed, or null when there isn't one. */
export function bearerToken(req: Request): string | null {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return null;
  return authHeader.slice("Bearer ".length).trim() || null;
}

// ─── Verifying the bearer (MESITA-5469) ─────────────────────────────
//
// Auth signs sessions with an ES256 key whose public half Supabase hands
// every function as SUPABASE_JWKS. Checking the signature here saves the
// Auth server round trip (~35 ms) that getUser() costs on every call.
// decision: the trade-off is that a signed-out or deleted session is still
// honoured until its token expires (an hour at most); who may do what
// (super_admins, place_members, suspensions) is still read live per call.
// A token the local check can't settle (unknown key, legacy HS256, any
// error) falls back to getUser(), so a bad local read never locks anyone out.

/** The project's public signing keys, or null when the env has none. */
export function readJwks(raw = Deno.env.get("SUPABASE_JWKS")): { keys: JsonWebKey[] } | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.keys) && parsed.keys.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** The User fields the token carries. No created_at or identities: a door
 *  that needs those asks with `fresh`. Pure. */
export function userFromClaims(c: Record<string, unknown>): User {
  return {
    id: String(c.sub),
    aud: typeof c.aud === "string" ? c.aud : "authenticated",
    role: typeof c.role === "string" ? c.role : undefined,
    email: typeof c.email === "string" ? c.email : undefined,
    phone: typeof c.phone === "string" ? c.phone : undefined,
    is_anonymous: c.is_anonymous === true,
    app_metadata: (c.app_metadata ?? {}) as User["app_metadata"],
    user_metadata: (c.user_metadata ?? {}) as User["user_metadata"],
  } as User;
}

/** The bearer's user, verified locally when possible, or null. `fresh`
 *  always asks the Auth server (current app_metadata, created_at). */
export async function verifyBearer(
  token: string,
  env: { url: string; anonKey: string },
  opts: { fresh?: boolean } = {},
): Promise<User | null> {
  const client = createClient(env.url, env.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const jwks = opts.fresh ? null : readJwks();
  if (jwks) {
    // An expired token throws rather than returning an error: either way
    // it falls through to Auth, which refuses it.
    const claims = await client.auth
      // deno-lint-ignore no-explicit-any
      .getClaims(token, { jwks } as any)
      .then(({ data, error }) => (error ? null : data?.claims as Record<string, unknown> | undefined))
      .catch(() => null);
    if (typeof claims?.sub === "string") return userFromClaims(claims);
  }
  const { data, error } = await client.auth.getUser(token);
  return error || !data.user ? null : data.user;
}

export async function getAuthedUser(
  req: Request,
  env: EFEnv,
  opts: { fresh?: boolean } = {},
): Promise<
  | { ok: true; user: AuthedUser }
  | { ok: false; response: Response }
> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return {
      ok: false,
      response: json({ ok: false, error: "Missing bearer token" }, 401),
    };
  }
  const verified = await verifyBearer(authHeader.slice("Bearer ".length).trim(), env, opts);
  if (!verified) {
    return {
      ok: false,
      response: json({ ok: false, error: "Invalid session" }, 401),
    };
  }
  return { ok: true, user: shapeAuthedUser(verified) };
}

// Anonymous-OK variant for public facades (discovery decks, catalog,
// place suggestions) where a signed-in caller gets personalization but an
// anonymous caller is still served. Never returns a 401: a missing or
// invalid bearer simply yields `user: null`.
//
//   const { user } = await getOptionalAuthedUser(req, env);
//   if (user) { /* personalize */ }
export async function getOptionalAuthedUser(
  req: Request,
  env: EFEnv | AnonEnv,
): Promise<{ user: AuthedUser | null }> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return { user: null };
  }
  const verified = await verifyBearer(authHeader.slice("Bearer ".length).trim(), env);
  return { user: verified ? shapeAuthedUser(verified) : null };
}

// ─── Anonymous or member (MESITA-4246) ──────────────────────────────
//
// Anonymous mode: a visitor with no session browses Social and a place's
// likes line. Unlike getOptionalAuthedUser, a BROKEN session is not
// anonymous: it is a 401 `session_invalid`, so an expired member is never
// silently served the reduced, anonymous view.
//
//   no Authorization, the bearer is the project key (the app sends it when
//   there is no session), or a JWT whose role is `anon`  → anonymous
//   any other bearer that auth accepts                   → member
//   any other bearer                                     → 401

/** The `role` claim of a JWT, or null. Never verifies: the gateway or
 *  verifyBearer does that. */
export function jwtRole(token: string): string | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)));
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

/** Whether the bearer is no person at all (pure). */
export function isAnonymousBearer(token: string | null, req: Request, anonKey: string): boolean {
  if (!token) return true;
  if (token === anonKey) return true;
  const apikey = (req.headers.get("apikey") ?? "").trim();
  if (apikey && token === apikey) return true;
  return jwtRole(token) === "anon";
}

export async function classifyCaller(
  req: Request,
  env: EFEnv | AnonEnv,
): Promise<
  | { ok: true; user: AuthedUser | null }
  | { ok: false; response: Response }
> {
  const token = bearerToken(req);
  if (isAnonymousBearer(token, req, env.anonKey)) return { ok: true, user: null };
  const verified = await verifyBearer(token!, env);
  if (!verified) {
    return {
      ok: false,
      response: json({ ok: false, code: "session_invalid", error: "Invalid session" }, 401),
    };
  }
  if (verified.is_anonymous) return { ok: true, user: null };
  return { ok: true, user: shapeAuthedUser(verified) };
}

// ─── Admin client ───────────────────────────────────────────────────

export function adminClient(env: EFEnv): SupabaseClient {
  return createClient(env.url, env.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// ─── Anon client ────────────────────────────────────────────────────

// RLS-scoped anonymous client for PUBLIC read EFs (catalog, place detail,
// tag/category vocabularies). Row visibility rests entirely on the anon
// RLS policies — this client can never read past them. Counterpart to
// `adminClient`; pairs with `readAnonEnv`. (EFEnv is structurally
// assignable to AnonEnv, so full-env EFs can call this too.)
export function anonClient(env: AnonEnv): SupabaseClient {
  return createClient(env.url, env.anonKey);
}

// ─── Super-admin (re-export — implementation in auth-super-admin.ts) ─

export { checkSuperAdmin, requireSuperAdmin } from "./auth-super-admin.ts";

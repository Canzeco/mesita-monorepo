// The door every Edge Function opens through: one per caller, all in this
// file, all the same shape (MESITA-3612). The EF name's prefix says which
// door it uses:
//
//   door                        callers                     who gets in
//   openRequest                 service-*, public-*,        anyone (POST); the handler
//                               consumer-* with its own     checks its own proof
//                               in-code auth
//   requireConsumerRequest      consumer-*                  a signed-in guest
//   consumerOrAnonymousRequest  consumer-* (Social)         a guest, or nobody
//   requireBusinessRequest      business-*                  a Google sign-in
//   requireBusinessSuperAdmin   business-* (ops only)       ...who is a super-admin
//   requireAdminRequest         admin-*                     a super-admin
//   requireAgentRequest         agent-*                     x-agent-secret
//   requireInternalRequest      cron-*, internal-*          a service-role bearer
//   requireEnrichWriteRequest   internal-enricher-*         ENRICH_WRITE_KEY
//
// Webhooks (webhook-*) answer their vendor's own protocol (signatures, plain
// text, hook envelopes) and open by hand.
//
// Every door runs openRequest first, in this order: CORS preflight, method
// (405), env (500), service-role client. Then its own check. A door returns
// its context, or the exact Response to send:
//
//   const ctx = await requireConsumerRequest(req);
//   if (ctx instanceof Response) return ctx;
//   const { env, admin, user } = ctx;
//
// The body is read after the door, in the handler: every caller's 401/403
// comes before its 400.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { corsPreflight, json, rejectUnlessMethods, servingFunction } from "./http.ts";
import { adminClient, type AuthedUser, bearerToken, classifyCaller, type EFEnv, getAuthedUser, readEFEnv } from "./auth.ts";
import { checkSuperAdmin, isBusinessGoogleAccount, isGoogleAccount, requireSuperAdmin } from "./auth-super-admin.ts";
import { requireInternalCaller } from "./internal.ts";
import { checkTestGuest, testGuestRule } from "./test-guest.ts";
import { timingSafeEqual } from "./timing-safe-equal.ts";
import { AGENT_SECRET, AGENT_TOOL_DOOR_VERSION, readAgentSecret } from "./agent-secrets.ts";

export type OpenRequest = { env: EFEnv; admin: SupabaseClient };
export type UserRequest = OpenRequest & { user: AuthedUser };
/** `testGuest` is true only on a function test-guest.ts limits. */
export type ConsumerRequest = UserRequest & { testGuest: boolean };
export type InternalRequest = OpenRequest & { callerName: string };

/** The four steps every door shares. `methods` defaults to POST. */
export function openRequest(req: Request, methods: readonly string[] = ["POST"]): OpenRequest | Response {
  if (req.method === "OPTIONS") return corsPreflight();
  const methodReject = rejectUnlessMethods(req, ...methods);
  if (methodReject) return methodReject;
  const envRes = readEFEnv();
  if (!envRes.ok) return envRes.response;
  return { env: envRes.env, admin: adminClient(envRes.env) };
}

/** The signed-in caller, or the 401 to send. */
async function withUser(req: Request, ctx: OpenRequest, unauthorized?: Response, fresh = false): Promise<UserRequest | Response> {
  const authRes = await getAuthedUser(req, ctx.env, { fresh });
  if (!authRes.ok) return unauthorized ?? authRes.response;
  // An anonymous Auth session is no one's sign-in (MESITA-2137): defense in
  // depth, since anonymous sign-ins are off in config.toml.
  if (authRes.user.raw?.is_anonymous === true) return unauthorized ?? json({ ok: false, code: "sign_in", error: "Sign in to continue" }, 401);
  return { ...ctx, user: authRes.user };
}

// ─── consumer-* ─────────────────────────────────────────────────

export type ConsumerDoor = {
  /** The 401's words for a guest who isn't signed in: the reply becomes
   *  `{ ok:false, code:"sign_in", error: signIn }`, which the app turns into
   *  its sign-in sheet. Without it the 401 is auth's own. */
  signIn?: string;
  methods?: readonly string[];
  /** Open to a suspended guest (MESITA-4899): their own profile read, sign-in
   *  and closing the account. */
  suspendedOk?: boolean;
  /** Ask the Auth server for the user instead of trusting the token
   *  (MESITA-5469): sign-in needs current app_metadata and created_at. */
  fresh?: boolean;
};

/** The 403 a suspended guest gets, or null. A failed read lets them through:
 *  an outage here never locks every guest out. */
async function refuseSuspended(ctx: OpenRequest, userId: string): Promise<Response | null> {
  const { data, error } = await ctx.admin.from("consumer_suspensions").select("id").eq("consumer_id", userId).is("reinstated_at", null).maybeSingle();
  if (error) console.error(`[suspended] read: ${error.message}`);
  return data ? json({ ok: false, code: "suspended", error: "This account is suspended. Write to support@mesita.ai." }, 403) : null;
}

/** The two limits on a signed-in guest: suspended, then the test guest's. */
async function admitGuest(
  req: Request,
  ctx: OpenRequest,
  user: UserRequest,
  suspendedOk = false,
): Promise<ConsumerRequest | Response> {
  const [suspended, test] = await Promise.all([
    suspendedOk ? null : refuseSuspended(ctx, user.user.id),
    checkTestGuest(ctx.admin, user.user.id, testGuestRule(servingFunction(req))),
  ]);
  return suspended ?? test.refusal ?? { ...user, testGuest: test.testGuest };
}

export async function requireConsumerRequest(req: Request, door: ConsumerDoor = {}): Promise<ConsumerRequest | Response> {
  const ctx = openRequest(req, door.methods);
  if (ctx instanceof Response) return ctx;
  const unauthorized = door.signIn === undefined
    ? undefined
    : json({ ok: false, code: "sign_in", error: door.signIn }, 401);
  const user = await withUser(req, ctx, unauthorized, door.fresh);
  if (user instanceof Response) return user;
  return await admitGuest(req, ctx, user, door.suspendedOk);
}

/** A consumer-* read an anonymous visitor may also make (MESITA-4246):
 *  `user` is null for no session or the project key, the 401
 *  `session_invalid` for a broken session (never served as anonymous). */
export async function consumerOrAnonymousRequest(
  req: Request,
): Promise<(OpenRequest & { user: AuthedUser | null; testGuest: boolean }) | Response> {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const who = await classifyCaller(req, ctx.env);
  if (!who.ok) return who.response;
  if (!who.user) return { ...ctx, user: null, testGuest: false };
  return await admitGuest(req, ctx, { ...ctx, user: who.user });
}

// ─── business-* ─────────────────────────────────────────────────
//
// GOOGLE ACCOUNTS ONLY (Pato, 2026-11-02, MESITA-3105): the Business app
// signs in with Google; a phone session gets 403 `google_only`, so a guest's
// consumer-app cookie can never open the Business app. Who may touch which
// place is `place-access.ts`, asked per place after this.
//
// A REAL Google sign-in (MESITA-6592): the account must hold no password
// identity and a Google identity under its own email, read from the Auth
// server (`fresh`), since the token carries no identities. Otherwise a
// password sign-up for the owner's address plus a linked Google account
// passed, and business-identity-get accepted the owner's invites.

/** The Business door's test is `isBusinessGoogleAccount` (a real Google
 *  sign-in, read fresh); `isGoogleAccount` is only its first half, a Google
 *  provider with an email (auth-super-admin.ts). Pure. */
export { isBusinessGoogleAccount, isGoogleAccount };

export async function requireBusinessRequest(req: Request): Promise<UserRequest | Response> {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const userCtx = await withUser(req, ctx, undefined, true);
  if (userCtx instanceof Response) return userCtx;
  if (!isBusinessGoogleAccount(userCtx.user)) {
    return json({ ok: false, code: "google_only", error: "Mesita Business signs in with a Google account" }, 403);
  }
  return userCtx;
}

/** A super-admin-only business door: the context, or 403. */
export async function requireBusinessSuperAdmin(req: Request): Promise<UserRequest | Response> {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  try {
    if (!(await checkSuperAdmin(ctx.admin, ctx.user))) {
      return json({ ok: false, error: "Not a super-admin" }, 403);
    }
  } catch (err) {
    console.error("super_admins read failed", err instanceof Error ? err.message : err);
    return json({ ok: false, error: "Access check failed" }, 500);
  }
  return ctx;
}

// ─── admin-* ────────────────────────────────────────────────────

/** A super-admin: 401 with no identity on the session, 403 with
 *  `forbiddenMessage` (default "Not a super-admin") otherwise. */
export async function requireAdminRequest(req: Request, forbiddenMessage?: string): Promise<UserRequest | Response> {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const userCtx = await withUser(req, ctx);
  if (userCtx instanceof Response) return userCtx;
  const saRes = await requireSuperAdmin(userCtx.admin, userCtx.user, forbiddenMessage);
  if (!saRes.ok) return saRes.response;
  return userCtx;
}

// ─── eleven-* ───────────────────────────────────────────────────────

/** An ElevenLabs agent tool: `x-agent-secret` matches the agents' tool
 *  secret in Vault (agents_tool_secret, MESITA-5623), else 401. A call with
 *  no header is refused before Vault is read; a read that fails is a 503,
 *  logged without the secret. A refusal answers `door`, the version the
 *  agents deploy waits for on every agent-* function (agent-secrets.ts). */
export async function requireAgentRequest(req: Request): Promise<OpenRequest | Response> {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  return await checkAgentSecret(ctx, req.headers.get("x-agent-secret"));
}

/** The check behind requireAgentRequest, on a context already opened. */
export async function checkAgentSecret(ctx: OpenRequest, header: string | null): Promise<OpenRequest | Response> {
  const rejected = () => json({ ok: false, error: "agent tool secret rejected", door: AGENT_TOOL_DOOR_VERSION }, 401);
  const sent = (header ?? "").trim();
  if (!sent) return rejected();
  const saved = await readAgentSecret(ctx.admin, AGENT_SECRET.tool);
  if (!saved.ok) {
    console.error(`[agent-tool] the tool secret could not be read: ${saved.error}`);
    return json({ ok: false, error: "agent tool secret could not be read" }, 503);
  }
  if (!saved.secret || !timingSafeEqual(sent, saved.secret)) return rejected();
  return ctx;
}

// ─── supabase-cron-* · supabase-edgefunc-* ──────────────────────────

/** Another EF or pg_cron with a service-role bearer. Only on a
 *  verify_jwt = true function: read the invariant in internal.ts. */
export function requireInternalRequest(req: Request): InternalRequest | Response {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const gate = requireInternalCaller(req, ctx.env);
  if (!gate.ok) return gate.response;
  return { ...ctx, callerName: gate.callerName };
}

// ─── enricher-edgefunc-* ────────────────────────────────────────────

/** Render's Enricher: `Authorization: Bearer <ENRICH_WRITE_KEY>`. These run
 *  verify_jwt = false, so this key — never the internal role check — is
 *  their lock. 500 when the key is unset, 401 on a mismatch. */
export function requireEnrichWriteRequest(req: Request): OpenRequest | Response {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const expected = (Deno.env.get("ENRICH_WRITE_KEY") ?? "").trim();
  if (!expected) return json({ ok: false, error: "Server misconfigured" }, 500);
  const sent = bearerToken(req);
  if (!sent || !timingSafeEqual(sent, expected)) return json({ ok: false, error: "Unauthorized" }, 401);
  return ctx;
}

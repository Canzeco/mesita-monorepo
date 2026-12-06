// requireInternalCaller is the auth gate on every cron and internal function.
// It decodes the bearer's payload (the gateway verified the signature), so
// these pin who passes: a service_role JWT or our own sb_secret key, and
// nobody else (MESITA-6177).

import { assertEquals } from "jsr:@std/assert@1";
import type { EFEnv } from "./auth.ts";
import { requireInternalCaller } from "./internal.ts";

const SECRET = "sb_secret_abcdefghijklmnopqrstuvwxyz";
const env = { url: "https://x.supabase.co", anonKey: "sb_publishable_abc", serviceKey: SECRET } as EFEnv;

function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64(payload)}.sig`;
}

function call(bearer: string | null, e: EFEnv = env) {
  const headers = new Headers({ "X-Internal-Caller": "cron-test" });
  if (bearer !== null) headers.set("Authorization", `Bearer ${bearer}`);
  return requireInternalCaller(new Request("https://x/f", { method: "POST", headers }), e);
}

function status(bearer: string | null, e: EFEnv = env): number {
  const r = call(bearer, e);
  return r.ok ? 200 : r.response.status;
}

Deno.test("no bearer is 401", () => {
  assertEquals(status(null), 401);
});

Deno.test("an anon-role JWT is 403", () => {
  assertEquals(status(jwt({ role: "anon" })), 403);
});

Deno.test("a publishable key is 403", () => {
  assertEquals(status("sb_publishable_abc"), 403);
});

Deno.test("the matching secret key passes, a different one does not", () => {
  const r = call(SECRET);
  assertEquals(r.ok && r.callerName, "cron-test");
  assertEquals(status("sb_secret_wrong"), 403);
});

Deno.test("a service_role JWT passes, an expired one does not", () => {
  assertEquals(status(jwt({ role: "service_role" })), 200);
  assertEquals(status(jwt({ role: "service_role", exp: 1 })), 403);
});

Deno.test("a JWT that is not service_role never passes, even equal to a JWT service key", () => {
  const anon = jwt({ role: "anon" });
  assertEquals(status(anon, { ...env, serviceKey: anon }), 403);
});

Deno.test("with a JWT service key, only that exact key passes", () => {
  const key = jwt({ role: "service_role", ref: "a" });
  const e = { ...env, serviceKey: key };
  assertEquals(status(key, e), 200);
  assertEquals(status(jwt({ role: "service_role", ref: "b" }), e), 403);
});

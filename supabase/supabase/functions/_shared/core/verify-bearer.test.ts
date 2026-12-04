// MESITA-5469: the bearer is verified locally against SUPABASE_JWKS. A token
// signed by the project's key passes with no network call; a forged or
// expired one never passes (it falls back to Auth, which refuses it).

import { assert, assertEquals } from "jsr:@std/assert@1";
import { readJwks, verifyBearer } from "./auth.ts";

const KID = "test-kid";
const ALG = { name: "ECDSA", namedCurve: "P-256" } as const;
const ENV = { url: "https://example.supabase.co", anonKey: "anon" };

function b64url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === "string" ? bytes : String.fromCharCode(...bytes);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sign(key: CryptoKey, payload: Record<string, unknown>): Promise<string> {
  const head = b64url(JSON.stringify({ alg: "ES256", kid: KID, typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}

const project = await crypto.subtle.generateKey(ALG, true, ["sign", "verify"]);
const stranger = await crypto.subtle.generateKey(ALG, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", project.publicKey)), kid: KID, alg: "ES256", key_ops: ["verify"] };

const claims = (over: Record<string, unknown> = {}) => ({
  sub: "11111111-1111-1111-1111-111111111111",
  role: "authenticated",
  aud: "authenticated",
  email: "ops@example.com",
  app_metadata: { provider: "google", providers: ["google"] },
  exp: Math.floor(Date.now() / 1000) + 600,
  ...over,
});

/** Runs fn with SUPABASE_JWKS set and fetch recorded; Auth refuses every token. */
async function withEnv(fn: (calls: string[]) => Promise<void>) {
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  Deno.env.set("SUPABASE_JWKS", JSON.stringify({ keys: [jwk] }));
  globalThis.fetch = (input: string | URL | Request) => {
    calls.push(String(input instanceof Request ? input.url : input));
    return Promise.resolve(new Response(JSON.stringify({ code: 401, msg: "invalid JWT" }), { status: 401 }));
  };
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = realFetch;
    Deno.env.delete("SUPABASE_JWKS");
  }
}

Deno.test("verifyBearer: a token signed by the project's key passes with no network call", async () => {
  await withEnv(async (calls) => {
    const user = await verifyBearer(await sign(project.privateKey, claims()), ENV);
    assertEquals(user?.id, "11111111-1111-1111-1111-111111111111");
    assertEquals(user?.email, "ops@example.com");
    assertEquals((user?.app_metadata as { provider?: string }).provider, "google");
    assertEquals(calls, []);
  });
});

Deno.test("verifyBearer: a token signed by another key never passes", async () => {
  await withEnv(async (calls) => {
    assertEquals(await verifyBearer(await sign(stranger.privateKey, claims()), ENV), null);
    assert(calls.some((u) => u.endsWith("/auth/v1/user")), "falls back to Auth, which refuses it");
  });
});

Deno.test("verifyBearer: an expired token never passes", async () => {
  await withEnv(async () => {
    const old = await sign(project.privateKey, claims({ exp: Math.floor(Date.now() / 1000) - 60 }));
    assertEquals(await verifyBearer(old, ENV), null);
  });
});

Deno.test("verifyBearer: fresh always asks Auth", async () => {
  await withEnv(async (calls) => {
    assertEquals(await verifyBearer(await sign(project.privateKey, claims()), ENV, { fresh: true }), null);
    assert(calls.some((u) => u.endsWith("/auth/v1/user")));
  });
});

Deno.test("readJwks: missing, broken or empty is null", () => {
  assertEquals(readJwks(undefined), null);
  assertEquals(readJwks("{"), null);
  assertEquals(readJwks('{"keys":[]}'), null);
});

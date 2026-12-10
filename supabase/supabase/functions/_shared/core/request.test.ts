// requireAdminRequest is the one opening every admin-* EF runs before it
// touches operator data (MESITA-2982). These pin each failure reply — status
// and body, byte for byte what the inline sequence returned — and the
// success shape.
//
// No network: env is set per test and global fetch is stubbed, so the
// session lookup (GET /auth/v1/user) and the super_admins read
// (GET /rest/v1/super_admins) answer from here.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { isBusinessGoogleAccount, isGoogleAccount, requireAdminRequest, requireBusinessRequest, type UserRequest } from "./request.ts";

const ENV = {
  SUPABASE_URL: "https://stub.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
};
const USER = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "Ops@Example.com",
  phone: "",
  app_metadata: { provider: "google", providers: ["google"] },
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

type Stub = { session?: "valid" | "anonymous" | "invalid"; superAdmin?: boolean; user?: Record<string, unknown> };

async function withStubs<T>(
  stub: Stub,
  env: Record<string, string | undefined>,
  run: (calls: string[]) => Promise<T>,
): Promise<T> {
  const saved = Object.fromEntries([...new Set([...Object.keys(ENV), ...Object.keys(env)])].map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) Deno.env.delete(k);
    else Deno.env.set(k, v);
  }
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url.pathname);
    const reply = (body: unknown, status = 200) =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      );
    if (url.pathname === "/auth/v1/user") {
      if (stub.session === "anonymous") return reply({ ...USER, email: "", phone: "" });
      return stub.session === "valid"
        ? reply(stub.user ?? USER)
        : reply({ code: 401, error_code: "bad_jwt", msg: "invalid JWT" }, 401);
    }
    if (url.pathname === "/rest/v1/super_admins") {
      assertEquals(url.searchParams.get("email"), "eq.ops@example.com");
      return reply(stub.superAdmin ? [{ email: "ops@example.com", user_id: USER.id }] : []);
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

function post(headers: Record<string, string> = { Authorization: "Bearer jwt" }, method = "POST") {
  return new Request("https://ef.test/admin-web-x", { method, headers });
}

async function expectReply(res: UserRequest | Response, status: number, body: string | null) {
  assert(res instanceof Response, "expected a Response");
  assertEquals(res.status, status);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "*");
  assertEquals(await res.text(), body ?? "");
}

Deno.test("OPTIONS is the bare CORS preflight, before anything else", async () => {
  await withStubs({}, {}, async (calls) => {
    await expectReply(await requireAdminRequest(post({}, "OPTIONS")), 200, null);
    assertEquals(calls, []);
  });
});

Deno.test("a wrong method is the canonical 405", async () => {
  await withStubs({}, ENV, async (calls) => {
    await expectReply(
      await requireAdminRequest(post(undefined, "GET")),
      405,
      '{"ok":false,"error":"Method not allowed"}',
    );
    assertEquals(calls, []);
  });
});

for (const missing of Object.keys(ENV)) {
  Deno.test(`missing ${missing} is the 500 "Server misconfigured"`, async () => {
    await withStubs({}, { ...ENV, [missing]: undefined }, async (calls) => {
      await expectReply(
        await requireAdminRequest(post()),
        500,
        '{"ok":false,"error":"Server misconfigured"}',
      );
      assertEquals(calls, []);
    });
  });
}

Deno.test("no bearer token is a 401 with no lookup", async () => {
  await withStubs({}, ENV, async (calls) => {
    await expectReply(
      await requireAdminRequest(post({})),
      401,
      '{"ok":false,"error":"Missing bearer token"}',
    );
    assertEquals(calls, []);
  });
});

Deno.test("a rejected session is the 401 Invalid session", async () => {
  await withStubs({ session: "invalid" }, ENV, async (calls) => {
    await expectReply(
      await requireAdminRequest(post()),
      401,
      '{"ok":false,"error":"Invalid session"}',
    );
    assertEquals(calls, ["/auth/v1/user"]);
  });
});

Deno.test("a session with no email and no phone is the 401, with no lookup", async () => {
  await withStubs({ session: "anonymous" }, ENV, async (calls) => {
    await expectReply(
      await requireAdminRequest(post()),
      401,
      '{"ok":false,"error":"No identity on session"}',
    );
    assertEquals(calls, ["/auth/v1/user"]);
  });
});

Deno.test("a caller not in super_admins is the 403, default message", async () => {
  await withStubs({ session: "valid", superAdmin: false }, ENV, async (calls) => {
    await expectReply(
      await requireAdminRequest(post()),
      403,
      '{"ok":false,"error":"Not a super-admin"}',
    );
    assertEquals(calls, ["/auth/v1/user", "/rest/v1/super_admins"]);
  });
});

Deno.test("a caller not in super_admins is the 403 with the EF's own message", async () => {
  await withStubs({ session: "valid", superAdmin: false }, ENV, async () => {
    await expectReply(
      await requireAdminRequest(post(), "Only admins can create places."),
      403,
      '{"ok":false,"error":"Only admins can create places."}',
    );
  });
});

Deno.test("a super-admin gets env, the service-role client and the user", async () => {
  await withStubs({ session: "valid", superAdmin: true }, ENV, async () => {
    const res = await requireAdminRequest(post());
    assert(!(res instanceof Response), "expected the admin context");
    assertEquals(res.env, {
      url: ENV.SUPABASE_URL,
      anonKey: ENV.SUPABASE_ANON_KEY,
      serviceKey: ENV.SUPABASE_SERVICE_ROLE_KEY,
    });
    assertEquals(res.user.id, USER.id);
    assertEquals(res.user.emailLower, "ops@example.com");
    assertEquals(typeof res.admin.from, "function");
  });
});

// ─── business-*: Google accounts only (MESITA-3105) ─────────────

// deno-lint-ignore no-explicit-any
const u = (emailLower: string | null, app_metadata: Record<string, unknown>) => ({ emailLower, raw: { app_metadata } as any });

Deno.test("a Google sign-in with an email is let in", () => {
  assertEquals(isGoogleAccount(u("ana@gmail.com", { provider: "google", providers: ["google"] })), true);
  assertEquals(isGoogleAccount(u("ana@canzeco.com", { provider: "phone", providers: ["phone", "google"] })), true);
});

Deno.test("a phone session, an email-only session or no email is refused", () => {
  assertEquals(isGoogleAccount(u(null, { provider: "phone", providers: ["phone"] })), false);
  assertEquals(isGoogleAccount(u("ana@gmail.com", { provider: "email", providers: ["email"] })), false);
  assertEquals(isGoogleAccount(u(null, { provider: "google", providers: ["google"] })), false);
});

// ─── business-*: a REAL Google sign-in (MESITA-6592) ────────────
//
// The Business door reads the account's identities from the Auth server:
// a password identity, or a Google identity under another email, is the
// linking attack (a password sign-up for the owner's address plus the
// attacker's Google) and gets 403 google_only. A phone identity stays.

const googleId = (email: string) => ({ provider: "google", identity_data: { email } });
const bizUser = (providers: string[], identities: unknown[], email = "Owner@Restaurant.com") => ({
  ...USER,
  email,
  app_metadata: { provider: providers[0], providers },
  identities,
});
// deno-lint-ignore no-explicit-any
const shaped = (raw: any) => ({ emailLower: raw.email ? String(raw.email).toLowerCase() : null, raw });

Deno.test("business door: a plain Google account passes", () => {
  assertEquals(isBusinessGoogleAccount(shaped(bizUser(["google"], [googleId("owner@restaurant.com")]))), true);
});

Deno.test("business door: Google plus a password identity is refused", () => {
  const raw = bizUser(["email", "google"], [
    { provider: "email", identity_data: { email: "owner@restaurant.com" } },
    googleId("owner@restaurant.com"),
  ]);
  assertEquals(isBusinessGoogleAccount(shaped(raw)), false);
  // The identities list alone is enough, even if app_metadata lags.
  assertEquals(isBusinessGoogleAccount(shaped({ ...raw, app_metadata: { provider: "google", providers: ["google"] } })), false);
});

Deno.test("business door: a Google identity under another email is refused", () => {
  assertEquals(isBusinessGoogleAccount(shaped(bizUser(["google"], [googleId("attacker@gmail.com")]))), false);
});

Deno.test("business door: Google plus a phone identity passes", () => {
  const raw = bizUser(["phone", "google"], [{ provider: "phone", identity_data: {} }, googleId("OWNER@restaurant.com")]);
  assertEquals(isBusinessGoogleAccount(shaped(raw)), true);
});

Deno.test("business door: no identities list (token claims only) is refused", () => {
  const raw = bizUser(["google"], []);
  delete (raw as { identities?: unknown }).identities;
  assertEquals(isBusinessGoogleAccount(shaped(raw)), false);
  assertEquals(isBusinessGoogleAccount(shaped(bizUser(["google"], []))), false);
});

const GOOGLE_ONLY = '{"ok":false,"code":"google_only","error":"Mesita Business signs in with a Google account"}';

Deno.test("requireBusinessRequest: a linked password account is the 403 google_only, read from Auth", async () => {
  const user = bizUser(["email", "google"], [
    { provider: "email", identity_data: { email: "owner@restaurant.com" } },
    googleId("attacker@gmail.com"),
  ]);
  await withStubs({ session: "valid", user }, { ...ENV, SUPABASE_JWKS: '{"keys":[{"kty":"oct"}]}' }, async (calls) => {
    await expectReply(await requireBusinessRequest(post()), 403, GOOGLE_ONLY);
    // fresh: the Auth server is asked even with JWKS set.
    assertEquals(calls, ["/auth/v1/user"]);
  });
});

Deno.test("requireBusinessRequest: a plain Google account passes", async () => {
  const user = bizUser(["google"], [googleId("owner@restaurant.com")]);
  await withStubs({ session: "valid", user }, ENV, async () => {
    const res = await requireBusinessRequest(post());
    assert(!(res instanceof Response), "expected the context");
    assertEquals(res.user.emailLower, "owner@restaurant.com");
  });
});

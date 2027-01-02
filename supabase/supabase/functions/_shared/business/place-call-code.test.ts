// MESITA-3127: the claim call is proof that you run a place (auth).
import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { callTwiml, codeMatches, hashCode, newCode, TEST_CODE, toE164 } from "./place-call-code.ts";
import { callPlaceCode } from "./place-code-call-start.ts";
import { checkPlaceCode } from "./place-code-check.ts";

Deno.test("a code is six digits", () => {
  for (let i = 0; i < 200; i++) assert(/^\d{6}$/.test(newCode()));
});

Deno.test("the hash is bound to the place and the guest", async () => {
  const a = await hashCode("p1", "g1", "123456");
  assertEquals(a.length, 64);
  assertEquals(a, await hashCode("p1", "g1", "123456"));
  assertNotEquals(a, await hashCode("p2", "g1", "123456"));
  assertNotEquals(a, await hashCode("p1", "g2", "123456"));
});

Deno.test("only an international listing phone is dialed", () => {
  assertEquals(toE164("+52 55 1234 5678"), "+525512345678");
  assertEquals(toE164("55 1234 5678"), null);
  assertEquals(toE164(null), null);
});

Deno.test("the call says the code twice, in Spanish for Mexico", () => {
  const es = callTwiml("048213", "+525512345678");
  assertEquals(es.split("0. 4. 8. 2. 1. 3").length - 1, 2);
  assert(es.includes('language="es-MX"'));
  assert(callTwiml("048213", "+14155550100").includes('language="en-US"'));
});

// MESITA-5688: real claim calls are the claim_calls_live flag. Off, the call
// dials no one: a super-admin claims with the test code and anyone else is
// sent to the hand check (MESITA-8225). On, a random code is said by a
// Twilio call under the daily limits and the test code stops working.

const PLACE = "11111111-1111-4111-8111-111111111111";
const GUEST = "22222222-2222-4222-8222-222222222222";

/** A signed-in Google account; whether it is staff is the world's super_admins row. */
const USER = {
  id: GUEST,
  email: "guest@example.com",
  emailLower: "guest@example.com",
  raw: { app_metadata: { provider: "google", providers: ["google"] } },
} as unknown as AuthedUser;

type World = {
  flags: Record<string, unknown> | "error";
  slotOk: boolean;
  stored: { hash: string; attempts: number } | null;
  rpcs: { name: string; args: Record<string, unknown> }[];
  approved: number;
  approveFails?: boolean;
  /** Whether USER has a super_admins row, or that read fails. */
  staff: boolean | "error";
};

function world(flags: World["flags"] = {}, staff: World["staff"] = true): World {
  return { flags, staff, slotOk: true, stored: null, rpcs: [], approved: 0 };
}

type Op = { op: string; args: unknown[] };

/** The supabase-js chains the claim call and its check run, over one place and one guest. */
function fakeAdmin(w: World): SupabaseClient {
  const answer = (table: string, ops: Op[]) => {
    const has = (op: string) => ops.some((o) => o.op === op);
    const eqs = ops.filter((o) => o.op === "eq").map((o) => o.args as [string, unknown]);
    if (table === "app_config") {
      if (w.flags === "error") return { data: null, error: { message: "boom" } };
      return { data: { feature_flags: w.flags }, error: null };
    }
    if (table === "super_admins") {
      if (w.staff === "error") return { data: null, error: { message: "boom" } };
      return { data: w.staff ? { email: USER.emailLower, user_id: GUEST } : null, error: null };
    }
    if (table === "places") return { data: { id: PLACE, state: "active", phone: "+52 55 1234 5678" }, error: null };
    if (table === "place_members") return { data: has("maybeSingle") ? null : [], error: null };
    if (table === "place_verification_codes") {
      if (has("upsert")) {
        const row = ops.find((o) => o.op === "upsert")!.args[0] as { code_hash: string };
        w.stored = { hash: row.code_hash, attempts: 0 };
        return { data: null, error: null };
      }
      if (has("delete")) {
        const byHash = eqs.find(([c]) => c === "code_hash");
        if (!w.stored || (byHash && byHash[1] !== w.stored.hash)) return { data: [], error: null };
        w.stored = null;
        return { data: [{ place_id: PLACE }], error: null };
      }
      return { data: w.stored ? { attempts: w.stored.attempts } : null, error: null };
    }
    throw new Error(`unexpected table ${table}`);
  };
  const builder = (table: string) => {
    const ops: Op[] = [];
    // deno-lint-ignore no-explicit-any
    const b: any = {};
    for (const op of ["select", "eq", "is", "neq", "upsert", "delete", "maybeSingle"]) {
      b[op] = (...args: unknown[]) => {
        ops.push({ op, args });
        return b;
      };
    }
    b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) =>
      Promise.resolve().then(() => answer(table, ops)).then(ok, bad);
    return b;
  };
  return {
    from: (table: string) => builder(table),
    rpc: (name: string, args: Record<string, unknown>) => {
      w.rpcs.push({ name, args });
      if (name === "place_take_verification_send") return Promise.resolve({ data: { ok: w.slotOk }, error: null });
      if (name === "place_take_code_try") {
        if (!w.stored || w.stored.attempts >= (args.p_max as number)) return Promise.resolve({ data: null, error: null });
        w.stored.attempts += 1;
        return Promise.resolve({ data: w.stored.hash, error: null });
      }
      if (name === "place_code_spend_and_approve") {
        // One transaction: a failed approval leaves the code where it was.
        if (w.approveFails) return Promise.resolve({ data: null, error: { message: "approve failed" } });
        if (!w.stored || w.stored.hash !== args.p_code_hash) return Promise.resolve({ data: { ok: false, code: "expired" }, error: null });
        w.stored = null;
        w.approved += 1;
        return Promise.resolve({ data: { ok: true }, error: null });
      }
      throw new Error(`unexpected rpc ${name}`);
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

/** A fake Twilio: records each call request and answers 201. */
async function withFakeTwilio<T>(run: (calls: URLSearchParams[]) => Promise<T>): Promise<T> {
  const calls: URLSearchParams[] = [];
  const realFetch = globalThis.fetch;
  const env = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"].map((k) => [k, Deno.env.get(k)] as const);
  Deno.env.set("TWILIO_ACCOUNT_SID", "AC_test");
  Deno.env.set("TWILIO_AUTH_TOKEN", "token_test");
  globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
    assert(String(input).startsWith("https://api.twilio.com/"), String(input));
    calls.push(new URLSearchParams(String(init?.body)));
    return Promise.resolve(new Response(JSON.stringify({ sid: "CA_test" }), { status: 201 }));
  };
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = realFetch;
    for (const [k, v] of env) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

/** The code a call said, read back from its TwiML. */
function saidCode(call: URLSearchParams): string {
  const m = /:\s((?:\d\. ){5}\d)\./.exec(call.get("Twiml") ?? "");
  assert(m, call.get("Twiml") ?? "");
  return m[1].replaceAll(". ", "");
}

Deno.test("flag off, unset or unreadable, a super-admin: no call, test: true, and 123456 claims the place (auth)", async () => {
  for (const flags of [{}, { claim_calls_live: false }, "error"] as const) {
    const w = world(flags);
    const admin = fakeAdmin(w);
    await withFakeTwilio(async (calls) => {
      const res = await (await callPlaceCode(admin, USER, PLACE)).json();
      assertEquals(res.test, true, JSON.stringify(flags));
      assertEquals(calls.length, 0);
      assertEquals(w.rpcs.some((r) => r.name === "place_take_verification_send"), false);
      const check = await checkPlaceCode(admin, USER, PLACE, TEST_CODE);
      assertEquals(check.status, 200);
      assertEquals(w.approved, 1);
    });
  }
});

Deno.test("flag off, unset or unreadable, anyone else: no call, no code, and 123456 claims nothing (auth)", async () => {
  for (const flags of [{}, { claim_calls_live: false }, "error"] as const) {
    for (const staff of [false, "error"] as const) {
      const w = world(flags, staff);
      const admin = fakeAdmin(w);
      await withFakeTwilio(async (calls) => {
        const res = await callPlaceCode(admin, USER, PLACE);
        assertEquals(res.status, 502);
        // The claim forms open the hand check on this code.
        assertEquals((await res.json()).code, "call_failed");
        assertEquals(calls.length, 0);
        assertEquals(w.stored, null);
        assertEquals((await checkPlaceCode(admin, USER, PLACE, TEST_CODE)).status, 410);
        assertEquals(w.approved, 0);
      });
    }
  }
});

Deno.test("a test code already stored is refused for anyone but a super-admin (auth)", async () => {
  const w = world({});
  const admin = fakeAdmin(w);
  await withFakeTwilio(async () => {
    await callPlaceCode(admin, USER, PLACE);
    w.staff = false;
    assertEquals((await checkPlaceCode(admin, USER, PLACE, TEST_CODE)).status, 400);
    assertEquals(w.approved, 0);
  });
});

Deno.test("flag on: Twilio says a random code, 123456 is refused, the said code claims (auth)", async () => {
  const w = world({ claim_calls_live: true }, false);
  const admin = fakeAdmin(w);
  await withFakeTwilio(async (calls) => {
    const res = await (await callPlaceCode(admin, USER, PLACE)).json();
    assertEquals(res.test, false);
    assertEquals(calls.length, 1);
    assertEquals(calls[0].get("To"), "+525512345678");
    const said = saidCode(calls[0]);
    const send = w.rpcs.find((r) => r.name === "place_take_verification_send");
    assertEquals(send?.args, { p_place_id: PLACE, p_consumer_id: GUEST, p_channel: "call" });
    if (said !== TEST_CODE) {
      const wrong = await checkPlaceCode(admin, USER, PLACE, TEST_CODE);
      assertEquals(wrong.status, 400);
      assertEquals((await wrong.json()).code, "wrong_code");
      assertEquals(w.approved, 0);
    }
    const right = await checkPlaceCode(admin, USER, PLACE, said);
    assertEquals(right.status, 200);
    assertEquals(w.approved, 1);
  });
});

Deno.test("flag on: a used-up daily call slot (per place or per guest) dials no one (auth)", async () => {
  const w = world({ claim_calls_live: true });
  w.slotOk = false;
  await withFakeTwilio(async (calls) => {
    const res = await callPlaceCode(fakeAdmin(w), USER, PLACE);
    assertEquals(res.status, 429);
    assertEquals((await res.json()).code, "too_many_calls");
    assertEquals(calls.length, 0);
    assertEquals(w.stored, null);
  });
});

Deno.test("a test code stored while the flag was off is refused once it is on (auth)", async () => {
  const w = world({});
  const admin = fakeAdmin(w);
  await withFakeTwilio(async () => {
    assertEquals((await (await callPlaceCode(admin, USER, PLACE)).json()).test, true);
    w.flags = { claim_calls_live: true };
    const res = await checkPlaceCode(admin, USER, PLACE, TEST_CODE);
    assertEquals(res.status, 400);
    assertEquals(w.approved, 0);
  });
});

Deno.test("two right codes at once write the guest in once (auth)", async () => {
  const w = world({});
  const admin = fakeAdmin(w);
  await withFakeTwilio(async () => {
    await callPlaceCode(admin, USER, PLACE);
    const both = await Promise.all([
      checkPlaceCode(admin, USER, PLACE, TEST_CODE),
      checkPlaceCode(admin, USER, PLACE, TEST_CODE),
    ]);
    assertEquals(both.map((r) => r.status).sort(), [200, 410]);
    assertEquals(w.approved, 1);
  });
});

Deno.test("a failed approval answers 500 and the code is not spent (auth)", async () => {
  const w = world({});
  const admin = fakeAdmin(w);
  await withFakeTwilio(async () => {
    await callPlaceCode(admin, USER, PLACE);
    w.approveFails = true;
    assertEquals((await checkPlaceCode(admin, USER, PLACE, TEST_CODE)).status, 500);
    assertEquals(w.approved, 0);
    assertEquals(w.stored !== null, true);
    w.approveFails = false;
    assertEquals((await checkPlaceCode(admin, USER, PLACE, TEST_CODE)).status, 200);
  });
});

Deno.test("a test-code hash matches only in test mode", async () => {
  assertNotEquals(await hashCode("p1", "g1", TEST_CODE, "test"), await hashCode("p1", "g1", TEST_CODE));
  const live = await hashCode("p1", "g1", "048213");
  assertEquals(await codeMatches("live", "p1", "g1", "048213", live), true);
  assertEquals(await codeMatches("test", "p1", "g1", "048213", live), true);
  assertEquals(await codeMatches("off", "p1", "g1", "048213", live), true);
  const test = await hashCode("p1", "g1", TEST_CODE, "test");
  assertEquals(await codeMatches("test", "p1", "g1", TEST_CODE, test), true);
  assertEquals(await codeMatches("off", "p1", "g1", TEST_CODE, test), false);
  assertEquals(await codeMatches("live", "p1", "g1", TEST_CODE, test), false);
});

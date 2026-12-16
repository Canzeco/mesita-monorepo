// MESITA-6161: Ask turns cost real money (OpenAI, Google), so each takes a slot
// of ask_turns_per_member_day before any model is asked, and the greeting takes
// none.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type LimitSubject, PHONE_HASH_KEY_ENV } from "../core/limits.ts";
import { askTurnRefusal, askVisitorRefusal } from "./memo-ask.ts";

const MEMBER = "0b6f1c2e-7a3d-4e5f-8a9b-0c1d2e3f4a5b";

function fakeAdmin(answer: unknown, calls: unknown[]): SupabaseClient {
  return {
    rpc: (name: string, args: unknown) => {
      calls.push([name, args]);
      return Promise.resolve({ data: answer, error: null });
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

Deno.test("a turn over the member's daily limit is a 429 limit, and the slot is the member's", async () => {
  const calls: unknown[] = [];
  const quiet = console.warn;
  console.warn = () => {};
  try {
    const res = await askTurnRefusal(
      fakeAdmin({ ok: false, code: "limit", retry_at: "2027-01-01T00:00:00Z" }, calls),
      MEMBER,
      { query: "tacos near me" },
    );
    assertEquals(res?.status, 429);
    const body = await res!.json();
    assertEquals(body.code, "limit");
    assertEquals(body.limit, "ask_turns_per_member_day");
    assertEquals(calls, [["limit_take", { p_key: "ask_turns_per_member_day", p_subject: MEMBER }]]);
  } finally {
    console.warn = quiet;
  }
});

Deno.test("a turn within the limit goes through; the greeting takes no slot", async () => {
  const calls: unknown[] = [];
  const admin = fakeAdmin({ ok: true, code: "ok" }, calls);
  assertEquals(await askTurnRefusal(admin, MEMBER, { query: "tacos near me" }), null);
  assertEquals(calls.length, 1);
  assertEquals(await askTurnRefusal(admin, MEMBER, { query: "  " }), null);
  assertEquals(await askTurnRefusal(admin, MEMBER, {}), null);
  assertEquals(calls.length, 1);
});

Deno.test("a visitor's turn takes their address's slot and one of every visitor's together", async () => {
  const calls: unknown[] = [];
  const had = Deno.env.get(PHONE_HASH_KEY_ENV);
  Deno.env.set(PHONE_HASH_KEY_ENV, "test-key");
  try {
    const admin = fakeAdmin({ ok: true, code: "ok" }, calls);
    assertEquals(await askVisitorRefusal(admin, "a-hash" as LimitSubject, { query: "tacos" }), null);
    assertEquals(calls.map((c) => ((c as unknown[])[1] as { p_key: string }).p_key), ["ask_turns_per_visitor_day", "ask_turns_visitors_day"]);
    assertEquals(await askVisitorRefusal(admin, "a-hash" as LimitSubject, {}), null);
    assertEquals(calls.length, 2);
  } finally {
    if (had === undefined) Deno.env.delete(PHONE_HASH_KEY_ENV);
    else Deno.env.set(PHONE_HASH_KEY_ENV, had);
  }
});

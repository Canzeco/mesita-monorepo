// MESITA-6305: the inbound line's daily cap per caller number. Money: a cap
// that never refuses lets a loop drain the ElevenLabs and Twilio credits.

import { assert, assertEquals, assertNotEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CAPPED_SAY, INBOUND_CALL_LIMIT_KEY, inboundCallAnswer, inboundCallSubject, inboundCallSubjectValue, takeInboundCall } from "./inbound-cap.ts";
import { isLimitKey, MissingHashKeyError, PHONE_HASH_KEY_ENV } from "../core/limits.ts";

const KEY = "phone-hash-key";
const TAIL = "8183356200";

/** An admin client whose limit_take answers `answer` and records its args. */
function fakeAdmin(answer: { data?: unknown; error?: { message: string } | null }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const admin = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null });
    },
  } as unknown as SupabaseClient;
  return { admin, calls };
}

Deno.test("the key is a real limit", () => {
  assert(isLimitKey(INBOUND_CALL_LIMIT_KEY));
});

Deno.test("the count is the caller's number on their local day; the subject never holds the number", async () => {
  // 23:30 in Mexico City on Dec 8 is 05:30 UTC on Dec 9.
  const lateNight = new Date("2026-12-09T05:30:00Z");
  const nextMorning = new Date("2026-12-09T15:00:00Z");
  assertEquals(inboundCallSubjectValue(TAIL, lateNight), `inbound-call:${TAIL}:2026-12-08`);
  assertEquals(inboundCallSubjectValue(TAIL, nextMorning), `inbound-call:${TAIL}:2026-12-09`);
  const a = await inboundCallSubject(KEY, TAIL, lateNight);
  const b = await inboundCallSubject(KEY, TAIL, new Date("2026-12-08T18:00:00Z"));
  assertEquals(a, b, "the same local day is one count");
  assertNotEquals(a, await inboundCallSubject(KEY, TAIL, nextMorning), "midnight starts a new count");
  assertNotEquals(a, await inboundCallSubject(KEY, "8183356201", lateNight));
  assert(/^[0-9a-f]{64}$/.test(a) && !a.includes(TAIL));
});

Deno.test("a withheld or unreadable number shares one count instead of escaping the cap", () => {
  const at = new Date("2026-12-08T18:00:00Z");
  assertEquals(inboundCallSubjectValue("", at), inboundCallSubjectValue("12345", at));
  assert(inboundCallSubjectValue("", at).includes("withheld"));
});

Deno.test("over the cap the tool fails with the line to say; under it, or when the counter is down, the call goes on", () => {
  assertEquals(inboundCallAnswer({ status: "refused", retryAt: null }), {
    status: 429,
    body: { ok: false, kind: "capped", say: CAPPED_SAY },
  });
  assertEquals(inboundCallAnswer({ status: "allowed" }).status, 200);
  assertEquals(inboundCallAnswer({ status: "failed", error: "db down" }).status, 200);
});

Deno.test("takeInboundCall asks limit_take for this key and a hashed subject, and refuses on its refusal", async () => {
  const at = new Date("2026-12-08T18:00:00Z");
  const over = fakeAdmin({ data: { ok: false, code: "limit", max: 5, retry_at: null } });
  const refused = await takeInboundCall(over.admin, TAIL, at, KEY);
  assertEquals(refused.status, 429);
  assertEquals(over.calls, [{
    fn: "limit_take",
    args: { p_key: INBOUND_CALL_LIMIT_KEY, p_subject: await inboundCallSubject(KEY, TAIL, at) },
  }]);
  const under = fakeAdmin({ data: { ok: true, code: "ok", used: 3, max: 5 } });
  assertEquals((await takeInboundCall(under.admin, TAIL, at, KEY)).status, 200);
  // An unreadable answer is not a refusal.
  const odd = fakeAdmin({ data: { ok: false, code: "weird" } });
  assertEquals((await takeInboundCall(odd.admin, TAIL, at, KEY)).status, 200);
});

Deno.test("MESITA-5905: the take is keyed on PHONE_HASH_KEY; unset, it throws and asks nothing (money: fails closed)", async () => {
  const at = new Date("2026-12-08T18:00:00Z");
  const before = Deno.env.get(PHONE_HASH_KEY_ENV);
  try {
    Deno.env.set(PHONE_HASH_KEY_ENV, KEY);
    const keyed = fakeAdmin({ data: { ok: true, code: "ok" } });
    assertEquals((await takeInboundCall(keyed.admin, TAIL, at)).status, 200);
    assertEquals(keyed.calls[0].args.p_subject, await inboundCallSubject(KEY, TAIL, at));
    Deno.env.delete(PHONE_HASH_KEY_ENV);
    const unkeyed = fakeAdmin({ data: { ok: true, code: "ok" } });
    await assertRejects(() => takeInboundCall(unkeyed.admin, TAIL, at), MissingHashKeyError);
    assertEquals(unkeyed.calls, []);
  } finally {
    if (before === undefined) Deno.env.delete(PHONE_HASH_KEY_ENV);
    else Deno.env.set(PHONE_HASH_KEY_ENV, before);
  }
});

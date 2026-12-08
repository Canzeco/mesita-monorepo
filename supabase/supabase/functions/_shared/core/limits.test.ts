// The limit caller's promises (MESITA-5708): the key list and the seed are one
// set; a subject is an id or a hash, never a value in clear; and only an
// explicit answer from limit_take allows or refuses.

import { assert, assertEquals, assertNotEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { isLimitKey, LIMIT_KEYS, limitSubjectHash, limitSubjectId, limitTake, readLimitTake } from "./limits.ts";

/** What the tables accept (app_limit_takes_subject_shape). */
const SUBJECT_SHAPE = /^[0-9a-f-]{32,64}$/;

function fakeAdmin(answer: { data: unknown; error: { message: string } | null }, calls: unknown[] = []): SupabaseClient {
  return {
    rpc: (name: string, args: unknown) => {
      calls.push([name, args]);
      return Promise.resolve(answer);
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

Deno.test("the key list is the seed: every key has a row, every seeded row has a key", async () => {
  const dir = new URL("../../../migrations/", import.meta.url);
  const seeded = new Set<string>();
  // In version order, so a later delete removes what an earlier insert seeded.
  const names: string[] = [];
  for await (const entry of Deno.readDir(dir)) if (entry.name.endsWith(".sql")) names.push(entry.name);
  for (const name of names.sort()) {
    const sql = await Deno.readTextFile(new URL(name, dir));
    for (const block of sql.matchAll(/insert into public\.app_limits \(key, max, window_seconds\) values([\s\S]*?);/g)) {
      for (const row of block[1].matchAll(/\('([a-z0-9_]+)',/g)) seeded.add(row[1]);
    }
    // A limit removed later (MESITA-6304) leaves by its own delete.
    for (const gone of sql.matchAll(/delete from public\.app_limits where key = '([a-z0-9_]+)'/g)) seeded.delete(gone[1]);
  }
  assertEquals([...seeded].sort(), [...LIMIT_KEYS].sort());
  assert(isLimitKey("voucher_buys_per_guest_day"));
  assert(!isLimitKey("toString"));
  assert(!isLimitKey("not_a_limit"));
});

Deno.test("an id is a subject as it is; anything else is refused", () => {
  assertEquals(limitSubjectId("0B6F1C2E-7A3D-4E5F-8A9B-0C1D2E3F4A5B"), "0b6f1c2e-7a3d-4e5f-8a9b-0c1d2e3f4a5b");
  assertThrows(() => limitSubjectId("+5215512345678"));
  assertThrows(() => limitSubjectId("ana@example.com"));
  assertThrows(() => limitSubjectId(""));
});

Deno.test("a hashed subject fits the table, never holds the value, and is the same each time", async () => {
  const phone = "+5215512345678";
  const subject = await limitSubjectHash("service-key", phone);
  assert(SUBJECT_SHAPE.test(subject), subject);
  assert(!subject.includes("5215512345678"));
  assertEquals(await limitSubjectHash("service-key", phone), subject);
  assertNotEquals(await limitSubjectHash("service-key", "+5215512345679"), subject);
  assertNotEquals(await limitSubjectHash("another-key", phone), subject);
  await assertRejects(() => limitSubjectHash("", phone));
});

Deno.test("only an explicit answer allows or refuses", () => {
  assertEquals(readLimitTake({ ok: true, code: "ok", used: 1, max: 10 }), { status: "allowed" });
  assertEquals(readLimitTake({ ok: true, code: "off" }), { status: "allowed" });
  assertEquals(readLimitTake({ ok: true, code: "no_limit" }), { status: "allowed" });
  assertEquals(readLimitTake({ ok: false, code: "limit", max: 10, retry_at: "2026-12-04T10:00:00+00:00" }), {
    status: "refused",
    retryAt: "2026-12-04T10:00:00+00:00",
  });
  assertEquals(readLimitTake({ ok: false, code: "limit", max: 10, retry_at: null }), { status: "refused", retryAt: null });
  for (const raw of [null, undefined, true, false, "ok", [], {}, { ok: "true" }, { ok: false }, { ok: false, code: "other" }]) {
    assertEquals(readLimitTake(raw).status, "failed", JSON.stringify(raw));
  }
});

Deno.test("limitTake calls limit_take with the key and the subject, and a failed call is not a yes", async () => {
  const calls: unknown[] = [];
  const subject = limitSubjectId("0b6f1c2e-7a3d-4e5f-8a9b-0c1d2e3f4a5b");
  const ok = await limitTake(fakeAdmin({ data: { ok: true, code: "ok" }, error: null }, calls), "voucher_buys_per_guest_day", subject);
  assertEquals(ok, { status: "allowed" });
  assertEquals(calls, [["limit_take", { p_key: "voucher_buys_per_guest_day", p_subject: subject }]]);
  const failed = await limitTake(fakeAdmin({ data: null, error: { message: "boom" } }), "voucher_buys_per_guest_day", subject);
  assertEquals(failed, { status: "failed", error: "limit_take: boom" });
});

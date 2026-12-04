// Guard tests for the consumer aggregate validator + write door
// (MESITA-1247, aggregate 1 of 6 — picked for the smallest bounded write
// surface; see consumer-doc.ts's header for the count).
//
// Run: deno test supabase/functions/_shared/consumers/consumer-doc.test.ts
//
// Two groups:
//   1. validateConsumerPatch accept/reject — belt 2 of the two-belt pattern,
//      exercised directly against the invariants documented in consumer-doc.ts.
//   2. writeConsumer — proves the write door actually GATES: an invalid patch
//      never reaches the mock DB (it would throw if `.from()` were called),
//      and a valid patch reaches it through exactly the insert/update shape
//      each caller needs.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  type ConsumerPatch,
  disconnectInstagram,
  REMOVED_FIELD_APPEAR_ANONYMOUS,
  validateConsumerPatch,
  writeConsumer,
} from "./consumer-doc.ts";
import { tombstoneDeletedConsumer } from "./delete-history-free.ts";

// ── validateConsumerPatch: accept ──────────────────────────────────────────

Deno.test("validateConsumerPatch: accepts a well-formed profile patch", () => {
  const res = validateConsumerPatch({
    first_name: "Ana",
    last_name: "García",
    full_name: "Ana García",
    sex: "female",
    birthday: "2000-05-14",
    phone: "+525512345678",
    avatar_url: null,
  });
  assert(res.ok);
});

Deno.test("validateConsumerPatch: accepts code in canonical 0000-0000 format, and null", () => {
  assert(validateConsumerPatch({ code: "1234-5678" }).ok);
  assert(validateConsumerPatch({ code: null }).ok);
});

Deno.test("validateConsumerPatch: accepts the Instagram fact (handle + followers)", () => {
  const res = validateConsumerPatch({
    instagram_handle: "cafe.central",
    instagram_followers_count: 5000,
  });
  assert(res.ok);
});

Deno.test("validateConsumerPatch: accepts deleted_at ISO or null", () => {
  assert(validateConsumerPatch({ deleted_at: "2026-08-25T02:45:00.000Z" }).ok);
  assert(validateConsumerPatch({ deleted_at: null }).ok);
});

Deno.test("validateConsumerPatch: rejects a non-string deleted_at", () => {
  const res = validateConsumerPatch({ deleted_at: 1 });
  assert(!res.ok);
});

// ── validateConsumerPatch: reject ──────────────────────────────────────────

Deno.test("validateConsumerPatch: rejects a non-object input", () => {
  assert(!validateConsumerPatch(null).ok);
  assert(!validateConsumerPatch("nope").ok);
  assert(!validateConsumerPatch([1, 2, 3]).ok);
  assert(!validateConsumerPatch(42).ok);
});

Deno.test("validateConsumerPatch: rejects an unknown field (closed key set)", () => {
  const res = validateConsumerPatch({ id: "some-uuid" });
  assert(!res.ok);
  const res2 = validateConsumerPatch({ is_admin: true });
  assert(!res2.ok);
});

Deno.test("validateConsumerPatch: rejects country — nothing reads or writes it (MESITA-2144)", () => {
  const res = validateConsumerPatch({ country: "MX" });
  assert(!res.ok);
  assertEquals(res.error, "unknown consumer field: country");
});

Deno.test("validateConsumerPatch: rejects a malformed code", () => {
  assert(!validateConsumerPatch({ code: "12345678" }).ok, "no dash");
  assert(!validateConsumerPatch({ code: "123-4567" }).ok, "wrong grouping");
  assert(!validateConsumerPatch({ code: "ABCD-EFGH" }).ok, "non-digits");
});

Deno.test("validateConsumerPatch: rejects a sex outside the list; 'other' is in it (MESITA-4854)", () => {
  const res = validateConsumerPatch({ sex: "unknown" });
  assert(!res.ok);
  assert(validateConsumerPatch({ sex: "other" }).ok);
});

Deno.test("validateConsumerPatch: rejects a malformed Instagram handle", () => {
  assert(!validateConsumerPatch({ instagram_handle: "Not_Lower" }).ok, "uppercase");
  assert(!validateConsumerPatch({ instagram_handle: "a".repeat(31) }).ok, "too long");
  assert(!validateConsumerPatch({ instagram_handle: "has space" }).ok, "space");
});

Deno.test("validateConsumerPatch: rejects a negative or fractional follower count", () => {
  assert(!validateConsumerPatch({ instagram_followers_count: -1 }).ok);
  assert(!validateConsumerPatch({ instagram_followers_count: 12.5 }).ok);
});

Deno.test("validateConsumerPatch: rejects a malformed birthday", () => {
  assert(!validateConsumerPatch({ birthday: "05/14/2000" }).ok);
  assert(!validateConsumerPatch({ birthday: "not-a-date" }).ok);
});

// ── writeConsumer: the write door itself ───────────────────────────────────

/** Throws if the mock's .from() is ever called — proves validation gates
 * before any DB call happens. */
function unreachableAdmin(): SupabaseClient {
  return {
    from() {
      throw new Error("writeConsumer must not reach the DB on an invalid patch");
    },
  } as unknown as SupabaseClient;
}

Deno.test("writeConsumer: an invalid patch never reaches the DB", async () => {
  const admin = unreachableAdmin();
  // A real caller decodes HTTP JSON as `unknown` and casts to ConsumerPatch
  // before calling the write door — the same bypass of Belt 1 (the compiler)
  // this cast simulates. Belt 2 (validateConsumerPatch, run inside
  // writeConsumer below) is what catches an invalid value once TypeScript
  // can no longer see it.
  const invalidPatch = { sex: "unknown" } as unknown as ConsumerPatch;
  const res = await writeConsumer(admin, {
    mode: "update",
    id: "11111111-1111-1111-1111-111111111111",
    patch: invalidPatch,
  });
  assert(!res.ok);
  assertEquals(res.error, "sex must be 'male', 'female', 'other', or null");
});

// Minimal Supabase mock recording every write, with its table.
function fakeConsumerAdmin(opts: { row?: Record<string, unknown>; errorCode?: string } = {}): {
  admin: SupabaseClient;
  calls: { table: string; op: "insert" | "update" | "upsert"; value: Record<string, unknown> }[];
} {
  const calls: { table: string; op: "insert" | "update" | "upsert"; value: Record<string, unknown> }[] = [];
  const error = opts.errorCode ? { message: "conflict", code: opts.errorCode } : null;
  const admin = {
    from: (table: string) => ({
      insert(value: Record<string, unknown>) {
        calls.push({ table, op: "insert", value });
        return Promise.resolve({ data: null, error });
      },
      update(value: Record<string, unknown>) {
        calls.push({ table, op: "update", value });
        return { eq: () => Promise.resolve({ data: null, error }) };
      },
      upsert(value: Record<string, unknown>) {
        calls.push({ table, op: "upsert", value });
        return Promise.resolve({ data: null, error: null });
      },
      select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: opts.row ?? null, error: null }) }) }),
    }),
  } as unknown as SupabaseClient;
  return { admin, calls };
}

Deno.test("writeConsumer: an Instagram field goes to consumer_instagram only (MESITA-5507)", async () => {
  const { admin, calls } = fakeConsumerAdmin();
  const res = await writeConsumer(admin, {
    mode: "update",
    id: "consumer-1",
    patch: { instagram_followers_count: 3000 },
  });
  assert(res.ok);
  assertEquals(res.row, null);
  assertEquals(calls, [{
    table: "consumer_instagram",
    op: "upsert",
    value: { consumer_id: "consumer-1", instagram_followers_count: 3000 },
  }]);
});

Deno.test("writeConsumer: a mixed patch is split between the two tables (MESITA-5507)", async () => {
  const { admin, calls } = fakeConsumerAdmin();
  const res = await writeConsumer(admin, {
    mode: "update",
    id: "consumer-1",
    patch: { first_name: "Ana", instagram_handle_shown: null },
  });
  assert(res.ok);
  assertEquals(calls, [
    { table: "consumers", op: "update", value: { first_name: "Ana" } },
    { table: "consumer_instagram", op: "upsert", value: { consumer_id: "consumer-1", instagram_handle_shown: null } },
  ]);
});

Deno.test("writeConsumer: insert mode with select returns the re-read row", async () => {
  const { admin } = fakeConsumerAdmin({ row: { id: "consumer-1", code: "1234-5678" } });
  const res = await writeConsumer(admin, {
    mode: "insert",
    id: "consumer-1",
    patch: { code: "1234-5678" },
    select: "id, code",
  });
  assert(res.ok);
  assertEquals(res.row, { id: "consumer-1", code: "1234-5678" });
});

Deno.test("writeConsumer: surfaces the Postgres error code for a unique-violation retry", async () => {
  const { admin } = fakeConsumerAdmin({ errorCode: "23505" });
  const res = await writeConsumer(admin, {
    mode: "insert",
    id: "consumer-1",
    patch: { code: "1234-5678" },
  });
  assert(!res.ok);
  assertEquals(res.code, "23505");
});

// ── MESITA-4659: "Show my handle on Mesita" ────────────────────────────────

Deno.test("validateConsumerPatch: instagram_handle_shown is true, false or null only", () => {
  assert(validateConsumerPatch({ instagram_handle_shown: true }).ok);
  assert(validateConsumerPatch({ instagram_handle_shown: false }).ok);
  assert(validateConsumerPatch({ instagram_handle_shown: null }).ok);
  for (const bad of ["true", 1, 0, {}]) {
    const res = validateConsumerPatch({ instagram_handle_shown: bad });
    assert(!res.ok);
    if (!res.ok) assertEquals(res.error, "instagram_handle_shown must be a boolean or null");
  }
});

// Records every update and upsert; select(...).eq(...).maybeSingle() reads `row`.
function recordingAdmin(row: Record<string, unknown>) {
  const updates: Record<string, unknown>[] = [];
  const read = {
    eq: () => read,
    maybeSingle: () => Promise.resolve({ data: row, error: null }),
  };
  const admin = {
    from: () => ({
      select: () => read,
      update(value: Record<string, unknown>) {
        updates.push(value);
        return { eq: () => Promise.resolve({ data: null, error: null }) };
      },
      upsert(value: Record<string, unknown>) {
        updates.push(value);
        return Promise.resolve({ data: null, error: null });
      },
      delete: () => ({ eq: () => Promise.resolve({ error: null }) }),
    }),
    auth: { admin: { updateUserById: () => Promise.resolve({ error: null }) } },
  } as unknown as SupabaseClient;
  return { admin, updates };
}

Deno.test("disconnectInstagram: the sharing choice goes back to no choice (hidden)", async () => {
  const { admin, updates } = recordingAdmin({ avatar_url: null });
  const res = await disconnectInstagram(admin, "consumer-1");
  assert(res.ok);
  assertEquals(updates.length, 1);
  assertEquals(updates[0].consumer_id, "consumer-1");
  assertEquals(updates[0].instagram_handle, null);
  assertEquals("instagram_handle_shown" in updates[0], true);
  assertEquals(updates[0].instagram_handle_shown, null);
});

Deno.test("tombstoneDeletedConsumer: account deletion clears the sharing choice", async () => {
  const { admin, updates } = recordingAdmin({});
  const res = await tombstoneDeletedConsumer(admin, "consumer-1");
  assert(res.ok);
  const written = Object.assign({}, ...updates);
  assertEquals("instagram_handle_shown" in written, true);
  assertEquals(written.instagram_handle_shown, null);
});

// ── MESITA-4690: Public profile was removed ────────────────────────────────

Deno.test("validateConsumerPatch: appear_anonymous is refused with field_removed, whatever its value", () => {
  for (const v of [true, false, null]) {
    const r = validateConsumerPatch({ appear_anonymous: v });
    assertEquals(r, { ok: false, ...REMOVED_FIELD_APPEAR_ANONYMOUS });
  }
});

Deno.test("validateConsumerPatch: appear_anonymous wins over a valid key sent with it", () => {
  const r = validateConsumerPatch({ first_name: "Ana", appear_anonymous: false });
  assertEquals(r.ok, false);
  if (!r.ok) {
    assertEquals(r.code, "field_removed");
    assertEquals(r.error, REMOVED_FIELD_APPEAR_ANONYMOUS.error);
  }
});

Deno.test("writeConsumer: appear_anonymous never reaches the database", async () => {
  let touched = false;
  const admin = { from: () => { touched = true; throw new Error("no write expected"); } } as unknown as SupabaseClient;
  const r = await writeConsumer(admin, { mode: "update", id: "c1", patch: { appear_anonymous: true } as unknown as ConsumerPatch });
  assertEquals(r, { ok: false, ...REMOVED_FIELD_APPEAR_ANONYMOUS });
  assertEquals(touched, false);
});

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
import { disconnectInstagram, insertFirstConsumerRow, writeConsumer } from "./consumer-doc.ts";
import { type ConsumerPatch, REMOVED_FIELD_APPEAR_ANONYMOUS, validateConsumerPatch } from "./consumer-doc-patch.ts";
import { tombstoneDeletedConsumer } from "./delete-history-free.ts";
import { followerRead } from "./consumer-instagram.ts";

// ── validateConsumerPatch: accept ──────────────────────────────────────────

Deno.test("validateConsumerPatch: accepts a well-formed profile patch", () => {
  const res = validateConsumerPatch({
    first_name: "Ana",
    last_name: "García",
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

Deno.test("validateConsumerPatch: accepts the Instagram fact (handle + followers read)", () => {
  const res = validateConsumerPatch({
    instagram_handle: "cafe.central",
    ...followerRead(5000, new Date("2026-12-04T18:00:00.000Z")),
  });
  assert(res.ok);
  assertEquals(res.ok && res.patch.instagram_synced_at, "2026-12-04T18:00:00.000Z");
});

// MESITA-5589: the count and the time it was read are one fact.
Deno.test("followerRead: an unknown count is null with a null read time", () => {
  assertEquals(followerRead(null), { instagram_followers_count: null, instagram_synced_at: null });
  assertEquals(followerRead(0, new Date("2026-12-04T18:00:00.000Z")), {
    instagram_followers_count: 0,
    instagram_synced_at: "2026-12-04T18:00:00.000Z",
  });
});

Deno.test("validateConsumerPatch: a count never travels without its read time, nor a time without a count", () => {
  const together = "instagram_followers_count and instagram_synced_at are written together";
  const both = "instagram_followers_count and instagram_synced_at are both set or both null";
  const at = "2026-12-04T18:00:00.000Z";
  for (
    const [patch, error] of [
      [{ instagram_followers_count: 5000 }, together],
      [{ instagram_followers_count: null }, together],
      [{ instagram_synced_at: at }, together],
      [{ instagram_synced_at: null }, together],
      [{ instagram_followers_count: 5000, instagram_synced_at: null }, both],
      [{ instagram_followers_count: null, instagram_synced_at: at }, both],
    ] as const
  ) {
    const res = validateConsumerPatch(patch);
    assert(!res.ok, JSON.stringify(patch));
    if (!res.ok) assertEquals(res.error, error);
  }
  assert(validateConsumerPatch({ instagram_followers_count: null, instagram_synced_at: null }).ok);
  assert(validateConsumerPatch({ instagram_followers_count: 5000, instagram_synced_at: at }).ok);
  assert(!validateConsumerPatch({ instagram_followers_count: 5000, instagram_synced_at: "yesterday" }).ok);
  assert(validateConsumerPatch({ instagram_handle: "cafe.central" }).ok, "a handle alone: no count is known");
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
  const instagram_synced_at = "2026-12-04T18:00:00.000Z";
  for (const instagram_followers_count of [-1, 12.5]) {
    const res = validateConsumerPatch({ instagram_followers_count, instagram_synced_at });
    assert(!res.ok);
    if (!res.ok) assertEquals(res.error, "instagram_followers_count must be a non-negative integer or null");
  }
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
  calls: { table: string; op: "insert" | "update" | "upsert" | "rpc"; value: Record<string, unknown> }[];
} {
  const calls: { table: string; op: "insert" | "update" | "upsert" | "rpc"; value: Record<string, unknown> }[] = [];
  const error = opts.errorCode ? { message: "conflict", code: opts.errorCode } : null;
  const admin = {
    // MESITA-6169: both halves of a write go to one SQL function.
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ table: fn, op: "rpc", value: args });
      return Promise.resolve({ data: 1, error });
    },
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

Deno.test("writeConsumer: an Instagram field goes to the Instagram half of one write (MESITA-5507)", async () => {
  const { admin, calls } = fakeConsumerAdmin();
  const res = await writeConsumer(admin, {
    mode: "update",
    id: "consumer-1",
    patch: followerRead(3000, new Date("2026-12-04T18:00:00.000Z")),
  });
  assert(res.ok);
  assertEquals(res.row, null);
  assertEquals(calls, [{
    table: "consumer_write",
    op: "rpc",
    value: {
      p_mode: "update",
      p_id: "consumer-1",
      p_consumer: {},
      p_instagram: { instagram_followers_count: 3000, instagram_synced_at: "2026-12-04T18:00:00.000Z" },
      p_match: {},
    },
  }]);
});

Deno.test("writeConsumer: a mixed patch is split in two halves of ONE call (MESITA-6169)", async () => {
  const { admin, calls } = fakeConsumerAdmin();
  const res = await writeConsumer(admin, {
    mode: "update",
    id: "consumer-1",
    patch: { first_name: "Ana", instagram_handle_shown: null },
  });
  assert(res.ok);
  assertEquals(calls.length, 1, "one transaction, not one write per table");
  assertEquals(calls[0].value.p_consumer, { first_name: "Ana" });
  assertEquals(calls[0].value.p_instagram, { instagram_handle_shown: null });
});

Deno.test("writeConsumer: a patch that names no field is no write (MESITA-6169)", async () => {
  const { admin, calls } = fakeConsumerAdmin();
  const res = await writeConsumer(admin, { mode: "update", id: "consumer-1", patch: {} });
  assert(res.ok);
  assertEquals(calls, []);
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

// ── insertFirstConsumerRow (MESITA-7889) ───────────────────────────────────

/** `consumers` with its two unique constraints; codes are drawn in order. */
function fakeSignUpDb(rows: Map<string, string>, codes: string[]) {
  let inserts = 0;
  const clash = (name: string) => ({
    data: null,
    error: { code: "23505", message: `duplicate key value violates unique constraint "${name}"` },
  });
  const admin = {
    rpc(name: string, args?: { p_id: string; p_consumer: { code: string } }) {
      if (name === "consumer_code_generate") return Promise.resolve({ data: codes.shift(), error: null });
      inserts += 1;
      const { p_id, p_consumer } = args!;
      if (rows.has(p_id)) return Promise.resolve(clash("consumers_pkey"));
      if ([...rows.values()].includes(p_consumer.code)) return Promise.resolve(clash("consumers_code_key"));
      rows.set(p_id, p_consumer.code);
      return Promise.resolve({ data: 1, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, inserts: () => inserts };
}

Deno.test("insertFirstConsumerRow: a code clash retries with a new code, three attempts in all", async () => {
  const rows = new Map([["other", "0000-0001"]]);
  const db = fakeSignUpDb(rows, ["0000-0001", "0000-0002"]);
  assertEquals(await insertFirstConsumerRow(db.admin, "guest", null), { ok: true, row: null });
  assertEquals(rows.get("guest"), "0000-0002");

  const stuck = fakeSignUpDb(new Map([["other", "0000-0001"]]), Array(5).fill("0000-0001"));
  assertEquals(await insertFirstConsumerRow(stuck.admin, "guest", null), { ok: false, conflict: true });
  assertEquals(stuck.inserts(), 3);
});

Deno.test("insertFirstConsumerRow: an existing guest is neither duplicated nor retried", async () => {
  const rows = new Map([["guest", "0000-0001"]]);
  const db = fakeSignUpDb(rows, ["0000-0002", "0000-0003"]);
  assertEquals(await insertFirstConsumerRow(db.admin, "guest", null), { ok: false, conflict: true });
  assertEquals(db.inserts(), 1);
  assertEquals([...rows], [["guest", "0000-0001"]]);
});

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
    rpc(fn: string, args: Record<string, unknown>) {
      if (fn === "consumer_write") updates.push({ consumer_id: args.p_id, ...(args.p_consumer as object), ...(args.p_instagram as object) });
      return Promise.resolve({ data: 1, error: null });
    },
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
  const res = await disconnectInstagram(admin, "consumer-1", "https://project.supabase.co");
  assert(res.ok);
  assertEquals(updates.length, 1);
  assertEquals(updates[0].consumer_id, "consumer-1");
  assertEquals(updates[0].instagram_handle, null);
  assertEquals("instagram_handle_shown" in updates[0], true);
  assertEquals(updates[0].instagram_handle_shown, null);
  // MESITA-5589: the count goes with its read time.
  assertEquals(updates[0].instagram_followers_count, null);
  assertEquals("instagram_synced_at" in updates[0], true);
  assertEquals(updates[0].instagram_synced_at, null);
});

Deno.test("tombstoneDeletedConsumer: account deletion deletes the Instagram row and with it the sharing choice", async () => {
  const deleted: string[] = [];
  const { admin } = recordingAdmin({});
  const from = (admin as unknown as { from: (t: string) => Record<string, unknown> }).from;
  (admin as unknown as { from: (t: string) => unknown }).from = (table: string) => ({
    ...from(table),
    delete: () => ({
      eq: () => {
        deleted.push(table);
        return Promise.resolve({ error: null });
      },
    }),
  });
  const res = await tombstoneDeletedConsumer(admin, "consumer-1");
  assert(res.ok);
  assert(deleted.includes("consumer_instagram"));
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

// MESITA-5707: the write door holds the catalogs' two codes; pt-BR, which an
// older phone build sends, is stored as en (MESITA-7237).
Deno.test("validateConsumerPatch: locale is en, es-MX or null only; pt-BR is en", () => {
  for (const [v, stored] of [["en", "en"], ["es-MX", "es-MX"], ["pt-BR", "en"], [null, null]] as const) {
    const res = validateConsumerPatch({ locale: v });
    assert(res.ok, String(v));
    assertEquals(res.patch, { locale: stored });
  }
  for (const v of ["fr", "es", "", 5, "pt-br"]) {
    assert(!validateConsumerPatch({ locale: v }).ok, String(v));
  }
});

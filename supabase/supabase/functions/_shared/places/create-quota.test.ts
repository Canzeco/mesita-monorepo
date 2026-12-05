// _shared/places/create-quota.test.ts
//
// The daily add limit (MESITA-5764): every add door asks limit_take for
// `places_added_per_account_day` with the account's id, and answers the one
// `create_quota_exceeded` refusal past it, fail-closed when the take cannot
// be asked. limit_take's own count, window, hit log and race are pinned by
// pgTAP (MESITA-5708); the paid door's money cases are in
// place-create-payment.test.ts.
//
// The preview meter (consumer-places-suggest) keeps its insert-then-count
// over place_creation_attempts. This mock's insert is synchronous, so a
// Promise.all here is the same trace as a sequential loop: the tests below
// pin the count, the cleanup and per-consumer isolation, not a DB race.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { consumeDailyAddSlot, consumePreviewQuota, PLACES_ADDED_LIMIT, takePlaceAddSlot } from "./create-quota.ts";

const ACCOUNT = "00000000-0000-4000-8000-00000000b001";

// deno-lint-ignore no-explicit-any
function rpcAdmin(answer: { data?: unknown; error?: { message: string } | null }, seen: unknown[] = []): any {
  return {
    rpc(fn: string, args: unknown) {
      seen.push({ fn, args });
      return Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null });
    },
  };
}

Deno.test("an add takes one slot of places_added_per_account_day for the account's id", async () => {
  const seen: unknown[] = [];
  const take = await takePlaceAddSlot(rpcAdmin({ data: { ok: true } }, seen), ACCOUNT.toUpperCase());
  assertEquals(take, { status: "allowed" });
  assertEquals(seen, [{ fn: "limit_take", args: { p_key: PLACES_ADDED_LIMIT, p_subject: ACCOUNT } }]);
  assertEquals(await consumeDailyAddSlot(rpcAdmin({ data: { ok: true } }), ACCOUNT), { ok: true });
});

Deno.test("past the limit the door answers 429 create_quota_exceeded with when a slot frees", async () => {
  const retry = "2026-12-05T12:00:00.000Z";
  const slot = await consumeDailyAddSlot(rpcAdmin({ data: { ok: false, code: "limit", retry_at: retry } }), ACCOUNT);
  assert(!slot.ok);
  assertEquals(slot.refused, true);
  assertEquals(slot.response.status, 429);
  assertEquals(await slot.response.json(), {
    ok: false,
    code: "create_quota_exceeded",
    error: "You've reached the daily limit for adding new places. Try again tomorrow.",
    retry_at: retry,
  });
});

Deno.test("a take that cannot be asked refuses the add (fail closed)", async () => {
  for (const admin of [rpcAdmin({ error: { message: "down" } }), rpcAdmin({ data: "?" })]) {
    const slot = await consumeDailyAddSlot(admin, ACCOUNT);
    assert(!slot.ok);
    assertEquals(slot.refused, false);
    assertEquals(slot.response.status, 500);
  }
  // Not a uuid: never sent, never allowed.
  assertEquals((await takePlaceAddSlot(rpcAdmin({ data: { ok: true } }), "not-a-uuid")).status, "failed");
});

// ── The preview meter ────────────────────────────────────────────────────

type Row = { id: string; consumer_id: string; caller: string; created_at: string };

// deno-lint-ignore no-explicit-any
function makeFakeAdmin(store: Row[]): any {
  let n = 0;
  return {
    from(table: string) {
      if (table !== "place_creation_attempts") throw new Error(`unexpected table ${table}`);
      return {
        insert(row: { consumer_id: string; caller: string }) {
          const created = { id: String(++n), consumer_id: row.consumer_id, caller: row.caller, created_at: new Date().toISOString() };
          return {
            select: () => ({
              single: () => {
                store.push(created);
                return Promise.resolve({ data: { id: created.id }, error: null });
              },
            }),
          };
        },
        select() {
          const where: Record<string, string> = {};
          const builder = {
            eq(col: string, val: string) {
              where[col] = val;
              return builder;
            },
            gte() {
              const count = store.filter((r) =>
                Object.entries(where).every(([k, v]) => (r as Record<string, unknown>)[k] === v)
              ).length;
              return Promise.resolve({ count, error: null });
            },
          };
          return builder;
        },
        delete() {
          return {
            eq(col: string, val: string) {
              const i = store.findIndex((r) => (r as Record<string, unknown>)[col] === val);
              if (i >= 0) store.splice(i, 1);
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
  };
}

Deno.test("preview meter: exactly 20 of 25 previews pass, refused ones leave no row", async () => {
  const store: Row[] = [];
  const admin = makeFakeAdmin(store);
  let passed = 0;
  for (let i = 0; i < 25; i++) {
    if ((await consumePreviewQuota(admin, "consumer-1", `place-${i}`, 20)).ok) passed++;
  }
  assertEquals(passed, 20);
  assertEquals(store.length, 20);
});

Deno.test("preview meter: counts only previews, per consumer", async () => {
  const store: Row[] = [
    { id: "old", consumer_id: "consumer-1", caller: "consumer-place-create", created_at: new Date().toISOString() },
  ];
  const admin = makeFakeAdmin(store);
  assert((await consumePreviewQuota(admin, "consumer-1", "place-a", 1)).ok, "an old add row is not a preview");
  assert(!(await consumePreviewQuota(admin, "consumer-1", "place-b", 1)).ok);
  assert((await consumePreviewQuota(admin, "consumer-2", "place-a", 1)).ok);
});

// _shared/places/create-quota.test.ts
//
// The preview meter (consumer-places-suggest) keeps its insert-then-count
// over place_creation_attempts. This mock's insert is synchronous, so a
// Promise.all here is the same trace as a sequential loop: the tests below
// pin the count, the cleanup and per-consumer isolation, not a DB race.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { consumePreviewQuota, giveBackMonthlySlot, takeMonthlyAddSlot } from "./create-quota.ts";


Deno.test("source: the free door gives its month slot back on the verdict's 422, a server failure and a lost race", async () => {
  const handler = await Deno.readTextFile(new URL("./create-place-handler.ts", import.meta.url));
  assert(/\(created\.status === 422 \|\| created\.status >= 500 \|\| notListed\) && options\.onVerdictRefused\) await options\.onVerdictRefused\(state\)/.test(handler));
  assert(/code: "raced" \}\);\n\s+if \(options\.onVerdictRefused\) await options\.onVerdictRefused\(state\)/.test(handler));
  const consumer = await Deno.readTextFile(new URL("../../consumer-place-create/index.ts", import.meta.url));
  assert(consumer.includes("onVerdictRefused: consumerVerdictRefused(admin)"));
  const business = await Deno.readTextFile(new URL("../../business-place-create/index.ts", import.meta.url));
  assert(!business.includes("onVerdictRefused"), "the Business add takes no daily slot, so it gives none back (MESITA-6308)");
  const gates = await Deno.readTextFile(new URL("./create-place.ts", import.meta.url));
  // Every verdict createMinimalPlace answers is a 422, and the 422s are all
  // verdicts: a place refused, never a fault of Mesita's.
  for (const code of ["place_permanently_closed", "below_min_reviews", "category_not_on_mesita"]) assert(gates.includes(`code: "${code}"`), code);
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

Deno.test("the guest's month slot: a burst never passes the limit, and a given-back slot frees it", async () => {
  const store: Row[] = [];
  const admin = makeFakeAdmin(store);
  // A burst sees itself (insert, then count): at most the limit pass, and a
  // refused try leaves no row.
  const burst = await Promise.all([1, 2, 3, 4].map((i) => takeMonthlyAddSlot(admin, "consumer-1", `place-${i}`, 2)));
  const passed = burst.filter((t) => t.ok).length;
  assert(passed <= 2);
  assert(burst.every((t) => t.ok || t.limited), "a refusal past the limit says so");
  assertEquals(store.length, passed);
  // One at a time the limit is exact, and a given-back slot opens again.
  const one = await takeMonthlyAddSlot(admin, "consumer-2", "place-a", 1);
  assert(one.ok);
  assert(!(await takeMonthlyAddSlot(admin, "consumer-2", "place-b", 1)).ok);
  if (one.ok) await giveBackMonthlySlot(admin, one.id);
  assert((await takeMonthlyAddSlot(admin, "consumer-2", "place-c", 1)).ok);
  // The preview meter's rows are not the month's.
  assert((await consumePreviewQuota(admin, "consumer-3", "place-6", 1)).ok);
});

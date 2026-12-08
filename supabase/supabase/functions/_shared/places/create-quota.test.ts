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
import { consumeDailyAddSlot, consumePreviewQuota, giveBackDailyAddSlot, giveBackMonthlySlot, takeMonthlyAddSlot, PLACES_ADDED_LIMIT, takePlaceAddSlot } from "./create-quota.ts";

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
  // The free and Business doors name the add (a fresh uuid) so its slot can
  // be given back alone (MESITA-5896).
  const seenRef: unknown[] = [];
  const slot = await consumeDailyAddSlot(rpcAdmin({ data: { ok: true } }, seenRef), ACCOUNT);
  assert(slot.ok);
  assertEquals(seenRef, [{ fn: "limit_take", args: { p_key: PLACES_ADDED_LIMIT, p_subject: ACCOUNT, p_ref: slot.ref } }]);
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

// ── A refused verdict spends no slot (MESITA-5896) ─────────────────────────

/** limit_take and the give-back over real take rows, each with its ref. */
function fakeAddLimit(max: number) {
  const takes: Array<{ subject: string; ref: string | null }> = [];
  const hits: string[] = [];
  // deno-lint-ignore no-explicit-any
  const admin: any = {
    rpc(_fn: string, args: { p_key: string; p_subject: string; p_ref?: string }) {
      assertEquals(args.p_key, PLACES_ADDED_LIMIT);
      const mine = takes.filter((t) => t.subject === args.p_subject);
      if (args.p_ref && mine.some((t) => t.ref === args.p_ref)) return Promise.resolve({ data: { ok: true, code: "again" }, error: null });
      if (mine.length < max) {
        takes.push({ subject: args.p_subject, ref: args.p_ref ?? null });
        return Promise.resolve({ data: { ok: true, code: "ok" }, error: null });
      }
      hits.push(args.p_subject);
      return Promise.resolve({ data: { ok: false, code: "limit", retry_at: "2026-12-06T09:00:00.000Z" }, error: null });
    },
    from(table: string) {
      assertEquals(table, "app_limit_takes");
      const eqs: Record<string, unknown> = {};
      const q = {
        delete: () => q,
        eq(col: string, v: unknown) {
          eqs[col] = v;
          return q;
        },
        then(ok: (v: unknown) => unknown) {
          assert(typeof eqs.ref === "string", "the give-back names the add");
          for (let i = takes.length - 1; i >= 0; i--) {
            if (takes[i].subject === eqs.subject && takes[i].ref === eqs.ref) takes.splice(i, 1);
          }
          return Promise.resolve({ error: null }).then(ok);
        },
      };
      return q;
    },
  };
  return { admin, takes, hits };
}

/** One free add as the door runs it: the slot, then the verdict. */
async function add(f: ReturnType<typeof fakeAddLimit>, verdictRefuses: boolean): Promise<number> {
  const slot = await consumeDailyAddSlot(f.admin, ACCOUNT);
  if (!slot.ok) return slot.response.status;
  if (verdictRefuses) {
    await giveBackDailyAddSlot(f.admin, ACCOUNT, slot.ref);
    return 422;
  }
  return 201;
}

Deno.test("a place the verdict refuses does not spend the daily add slot", async () => {
  const f = fakeAddLimit(3);
  // Three places with too few reviews: refused, and nothing counted.
  for (let i = 0; i < 3; i++) assertEquals(await add(f, true), 422);
  assertEquals(f.takes.length, 0);
  assertEquals(f.hits, []);
  // The guest can still add three places today.
  for (let i = 0; i < 3; i++) assertEquals(await add(f, false), 201);
  assertEquals(await add(f, false), 429);
});

Deno.test("a refused verdict gives back its own slot, never an added place's", async () => {
  const f = fakeAddLimit(3);
  assertEquals(await add(f, false), 201);
  const kept = f.takes[0].ref;
  assertEquals(await add(f, true), 422);
  assertEquals(f.takes.map((t) => t.ref), [kept]);
});

Deno.test("source: the free door gives the slot back on the verdict's 422, a server failure and a lost race", async () => {
  const handler = await Deno.readTextFile(new URL("./create-place-handler.ts", import.meta.url));
  assert(/\(created\.status === 422 \|\| created\.status >= 500 \|\| notListed\) && options\.onVerdictRefused\) await options\.onVerdictRefused\(state\)/.test(handler));
  assert(/code: "raced" \}\);\n\s+if \(options\.onVerdictRefused\) await options\.onVerdictRefused\(state\)/.test(handler));
  const consumer = await Deno.readTextFile(new URL("../../consumer-place-create/index.ts", import.meta.url));
  assert(consumer.includes("onVerdictRefused: consumerVerdictRefused(admin, user.id)"));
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

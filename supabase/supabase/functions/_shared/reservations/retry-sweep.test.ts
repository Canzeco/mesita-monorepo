// MESITA-5641: the sweep ends tickets by the Give up number saved on Admin ›
// Reservations. When that number cannot be read the sweep stops for the
// minute; it must not go on with the seeds (6 tries, 120 minutes) and end a
// guest's reservation by a lead Pato did not set.

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { sweepReservations } from "./retry-sweep.ts";
import { loadReservationsConfig, readReservationsConfig, RETRY_SEED } from "./reservations-config.ts";

type Answer = { data: unknown; error: { message: string } | null };

/** A client that answers each table's query with one fixed result and
 *  records every table and every builder method the code under test used. */
function recordingClient(answers: Record<string, Answer>) {
  const calls: Array<{ table: string; method: string }> = [];
  const builder = (table: string) => {
    const answer = answers[table] ?? { data: [], error: null };
    // deno-lint-ignore no-explicit-any
    const b: any = new Proxy({}, {
      get(_t, method) {
        if (method === "then") {
          return (resolve: (a: Answer) => unknown) => resolve(answer);
        }
        return (..._args: unknown[]) => {
          calls.push({ table, method: String(method) });
          return b;
        };
      },
    });
    return b;
  };
  const admin = {
    from: (table: string) => {
      calls.push({ table, method: "from" });
      return builder(table);
    },
    rpc: (name: string) => {
      calls.push({ table: `rpc:${name}`, method: "rpc" });
      return builder(`rpc:${name}`);
    },
  } as unknown as SupabaseClient;
  return { admin, calls };
}

const ENV = { url: "http://localhost", anonKey: "anon", serviceKey: "service" };
const WRITES = new Set(["update", "insert", "upsert", "delete", "rpc"]);

Deno.test("a failed config read stops the sweep: no ticket is ended or woken by the seed numbers", async () => {
  const { admin, calls } = recordingClient({
    // Live work, so the sweep does not return idle before it reads the config.
    reservations: { data: [{ id: "t1" }], error: null },
    app_config: { data: null, error: { message: "connection reset" } },
  });
  const realFetch = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = () => {
    fetched++;
    return Promise.resolve(new Response("{}"));
  };
  try {
    await assertRejects(
      () => sweepReservations(admin, ENV, 25),
      Error,
      "reservations config read failed: connection reset",
    );
  } finally {
    globalThis.fetch = realFetch;
  }
  assert(calls.some((c) => c.table === "app_config"), "the sweep never read the config");
  assertEquals(calls.filter((c) => WRITES.has(c.method)), [], "the sweep wrote after a failed config read");
  // Only the live-work probe and the config read ran: no expiry, no wake list.
  assertEquals(
    [...new Set(calls.map((c) => c.table))].sort(),
    ["app_config", "reservation_calls", "reservation_changes", "reservations"],
  );
  assertEquals(calls.filter((c) => c.table === "reservations").map((c) => c.method), [
    "from",
    "select",
    "eq",
    "limit",
  ]);
  assertEquals(fetched, 0, "the sweep woke the caller after a failed config read");
});

Deno.test("readReservationsConfig tells a failed read from a row with no config", async () => {
  const failed = await readReservationsConfig(
    recordingClient({ app_config: { data: null, error: { message: "timeout" } } }).admin,
  );
  assertEquals(failed, { ok: false, error: "timeout" });

  const empty = await readReservationsConfig(
    recordingClient({ app_config: { data: null, error: null } }).admin,
  );
  assert(empty.ok);
  assertEquals(empty.config.retry, RETRY_SEED);

  const stored = await readReservationsConfig(
    recordingClient({
      app_config: {
        data: { reservations_config: { retry: { maxAttempts: 3, expireBeforeMinutes: 45 } } },
        error: null,
      },
    }).admin,
  );
  assert(stored.ok);
  // A row saved before the newer numbers existed reads their seeds.
  assertEquals(stored.config.retry, { ...RETRY_SEED, maxAttempts: 3, expireBeforeMinutes: 45 });

  // The lenient reader keeps its rule for the callers that only need the
  // safe test-call default: a failed read answers the seeds.
  const lenient = await loadReservationsConfig(
    recordingClient({ app_config: { data: null, error: { message: "timeout" } } }).admin,
  );
  assertEquals(lenient.retry, RETRY_SEED);
  assertEquals(lenient.testCall.enabled, true);
});

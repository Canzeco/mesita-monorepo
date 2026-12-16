// MESITA-5641: the sweep ends tickets by the Give up number saved on Admin ›
// Reservations. When that number cannot be read the sweep stops for the
// minute; it must not go on with the seeds (6 tries, 120 minutes) and end a
// guest's reservation by a lead Pato did not set.

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { sweepReservations, sweptEndCall } from "./retry-sweep.ts";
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

// MESITA-5920: the sweep's give-up-line and out-of-time ends ring a guest
// who chose App + call, as an end a call's result decides does; an app guest
// is told in the app only, and nothing rings at or after the table.
Deno.test("a swept end schedules a2's not_booked call for an App + call guest, due at the sweep's minute", () => {
  const zone = "America/Mexico_City";
  const now = new Date("2026-11-10T18:00:00Z"); // 12:00 local
  const table = "2026-11-10T20:00:00.000Z"; // 14:00 local
  for (
    const reason of [
      "expired: not confirmed 120 min before the table's time",
      "expired: the next try would ring less than 120 min before the table's time",
    ]
  ) {
    const p = sweptEndCall({ id: "t1", consumer_notify: "call", reserved_at: table }, zone, reason, now);
    assert(p, reason);
    assertEquals(p.callback_state, "scheduled");
    assertEquals(p.callback_next_attempt_at, now.toISOString());
    assertEquals(p.callback_attempts, 0);
    assertEquals(p.last_call_state, `${reason} — a2 tells the guest`);
    assertEquals(
      sweptEndCall({ id: "t1", consumer_notify: "app", reserved_at: table }, zone, reason, now),
      null,
    );
  }
  // The table is at the sweep's minute: no call.
  assertEquals(
    sweptEndCall({ id: "t1", consumer_notify: "call", reserved_at: now.toISOString() }, zone, "x", now),
    null,
  );
});

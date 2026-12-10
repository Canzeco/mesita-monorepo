// MESITA-6605: a place's counter-offer in the 00:00-06:00 ban, or one already
// gone by, is never stored: the guest could tap it and the ticket would be
// confirmed at a time Mesita never books. Runs the real report against a fake
// database and reads what reservation_write was asked to store.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { reportPlaceOutcome } from "./place-call-report.ts";

// Two days ahead: 19:00 CDMX the evening before D.
const D = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
const RESERVED_AT = `${D}T01:00:00.000Z`;

function fakeAdmin() {
  const writes: Record<string, unknown>[] = [];
  const ticket = {
    id: "t1",
    reference_code: "12345678",
    state: "pending",
    reserved_at: RESERVED_AT,
    place_id: "p1",
    run_id: "r1",
    notice_state: null,
    attempts_state: "running",
    time_window_minutes: 0,
  };
  const admin = {
    from(table: string) {
      let one = false;
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select: () => q,
        eq: () => q,
        in: () => q,
        maybeSingle: () => {
          one = true;
          return q;
        },
        single: () => {
          one = true;
          return q;
        },
        then: (ok: (v: unknown) => unknown) => {
          const row = table === "reservations" ? structuredClone(ticket) : null;
          const many = table === "places" ? [{ id: "p1", name: "X", timezone: "America/Mexico_City" }] : [];
          return Promise.resolve({ data: one ? row : many, error: null }).then(ok);
        },
      };
      return q;
    },
    rpc(_fn: string, args: Record<string, unknown>) {
      writes.push(args);
      return Promise.resolve({ data: true, error: null });
    },
  };
  return { admin: admin as unknown as SupabaseClient, writes };
}

Deno.test("report: a counter-offer of only 00:30 is refused and nothing is stored", async () => {
  const { admin, writes } = fakeAdmin();
  const res = await reportPlaceOutcome(admin, {
    reference_code: "12345678",
    call_context: "booking",
    alternatives: [{ time: "00:30", date: D }],
  }, "counter_offer");
  assertEquals(res.status, 422);
  assertEquals((await res.json()).error, "counter_offer alternatives are all unbookable");
  assertEquals(writes, []);
});

Deno.test("report: the 00:30 offer is dropped, the 21:30 one is stored", async () => {
  const { admin, writes } = fakeAdmin();
  const res = await reportPlaceOutcome(admin, {
    reference_code: "12345678",
    call_context: "booking",
    alternatives: [{ time: "00:30", date: D }, { time: "21:30" }, { time: "05:45" }],
  }, "counter_offer");
  assertEquals(res.status, 200);
  assertEquals((await res.json()).recorded.alternatives, [{ time: "21:30" }]);
  assertEquals(writes.length, 1);
  const stored = JSON.stringify(writes[0]);
  assertEquals(stored.includes("00:30") || stored.includes("05:45"), false, stored);
});

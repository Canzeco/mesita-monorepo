// MESITA-5851: the sweep acts on what is still true at its write, and Needs
// attention shows the note of the call a ticket is listed for.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { expireParkedOutOfTime, releaseIdleClaims } from "./reservation-doc.ts";
import { type FailedCall, withAttentionNotes } from "./reservation-legs-read.ts";
import { IN_FLIGHT } from "./call-outcome-legs.ts";

/** One parked ticket the sweep reads; `reparkedTo` moves its try between
 *  the read and the write (reservation_write then judges the `at` guard). */
function parkedTicketAdmin(readAt: string, reparkedTo: string | null) {
  const guards: unknown[] = [];
  const call = {
    reservation_id: "t1",
    kind: "attempt",
    subkind: null,
    status: "scheduled",
    attempts: 3,
    planned: 6,
    next_at: readAt,
    last_at: null,
    conversation_id: null,
    log: [],
    note: null,
    updated_at: "2026-12-04T18:00:00.000Z",
  };
  const ticket = {
    id: "t1",
    consumer_id: "c1",
    reference_code: "12345678",
    place_id: "p1",
    state: "pending",
    reserved_at: "2026-12-05T02:00:00.000Z",
    modification_of: null,
  };
  const admin = {
    from(table: string) {
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select: () => q,
        eq: () => q,
        in: () => q,
        order: () => q,
        range: () => q,
        then: (ok: (v: unknown) => unknown) =>
          Promise.resolve({ data: table === "reservations" ? [ticket] : [call], error: null }).then(ok),
      };
      return q;
    },
    rpc(_fn: string, args: Record<string, unknown>) {
      guards.push(args.p_guards);
      const at = (args.p_guards as Array<{ c: string; op: string; v: unknown }>).find((g) => g.op === "at");
      const current = reparkedTo ?? readAt;
      const holds = !!at && Date.parse(String(at.v)) === Date.parse(current);
      return Promise.resolve({ data: holds, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, guards };
}

Deno.test("expireParkedOutOfTime writes only while the try it judged is still the one parked", async () => {
  const late = "2026-12-05T01:30:00.000Z";
  const still = parkedTicketAdmin(late, null);
  const ended = await expireParkedOutOfTime(still.admin, { state: "unresolved" }, {}, () => true);
  assertEquals(ended.data.map((t) => t.id), ["t1"]);
  assert(
    (still.guards[0] as Array<Record<string, unknown>>).some((g) =>
      g.t === "attempt" && g.c === "next_at" && g.op === "at" && g.v === late
    ),
  );

  // Re-parked between the sweep's read and its write: left for the next sweep.
  const moved = parkedTicketAdmin(late, "2026-12-04T19:00:00.000Z");
  const kept = await expireParkedOutOfTime(moved.admin, { state: "unresolved" }, {}, () => true);
  assertEquals(kept.data, []);
});

Deno.test("releaseIdleClaims is one bounded statement with the in-flight rule by call kind", async () => {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const admin = {
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      return Promise.resolve({ data: ["t1", "t2"], error: null });
    },
  } as unknown as SupabaseClient;
  const res = await releaseIdleClaims(admin, Object.values(IN_FLIGHT), 25);
  assertEquals(res, { data: [{ id: "t1" }, { id: "t2" }], error: null });
  assertEquals(calls, [{
    fn: "reservation_release_idle_claims",
    args: {
      p_limit: 25,
      p_in_flight: {
        attempt: ["running"],
        callback: ["calling", "ringing"],
        notice: ["running"],
        reminder: ["calling", "ringing"],
      },
    },
  }]);
});

Deno.test("Needs attention shows the note of the call a ticket is listed for", () => {
  const rows = [
    { id: "notice", last_call_state: "confirmed — booking note" },
    { id: "guest", last_call_state: "confirmed — booking note" },
    { id: "booking", last_call_state: "failed: run crashed" },
    { id: "both", last_call_state: "booking note" },
  ];
  const failed: FailedCall[] = [
    { reservation_id: "notice", kind: "notice", note: "cancel notice (place) failed: HTTP 404" },
    { reservation_id: "guest", kind: "callback", note: "guest call not placed: HTTP 400" },
    { reservation_id: "booking", kind: "attempt", note: "failed: run crashed" },
    { reservation_id: "both", kind: "callback", note: "guest call failed" },
    { reservation_id: "both", kind: "notice", note: "notice failed" },
  ];
  assertEquals(withAttentionNotes(rows, failed).map((r) => r.last_call_state), [
    "cancel notice (place) failed: HTTP 404",
    "guest call not placed: HTTP 400",
    "failed: run crashed",
    // Listed first for its notice, as the screen names it.
    "notice failed",
  ]);
});

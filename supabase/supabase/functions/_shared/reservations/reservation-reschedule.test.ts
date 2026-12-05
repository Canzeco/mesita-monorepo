// MESITA-5851: a reschedule keeps the booking calls' log (MESITA-5654), and a
// call result that lands while the guest is moving the table is not lost. The
// reschedule reads the ticket, builds its patch from that read, and writes it
// under a compare-and-swap on the log it read: a result written in between
// fails the guard, the ticket is read again, and the result stays in the log
// with its real result instead of being closed as superseded.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  RESCHEDULE_COLUMNS,
  reschedulePatch,
  type RescheduleRow,
  writeRescheduled,
} from "./reservation-reschedule.ts";
import { asLog, keepForNewRound, SUPERSEDED_OUTCOME } from "./call-log.ts";
import type { ReservationAttempt } from "./reservation-doc.ts";
import type { SqlGuard } from "./reservation-split.ts";

const RINGING: ReservationAttempt = {
  n: 1,
  started_at: "2026-12-04T18:00:00.000Z",
  conversation_id: "conv-1",
  result: "ringing",
};
const ANSWERED: ReservationAttempt = {
  ...RINGING,
  result: "no_answer",
  ended_at: "2026-12-04T18:01:00.000Z",
  duration_secs: 40,
  outcome: "intent 1: no answer — retrying in 5 min",
  summary: null,
};

function row(over: Partial<RescheduleRow> = {}): RescheduleRow {
  return {
    id: "t1",
    state: "pending",
    reserved_at: "2026-12-10T02:00:00.000Z",
    consumer_id: "c1",
    reference_code: "12345678",
    reschedules_today: 0,
    reschedules_day: null,
    modification_of: null,
    place_id: "p1",
    change_state: "none",
    reported_verdict: null,
    reported_time: null,
    attempts: [RINGING],
    ...over,
  };
}

Deno.test("reschedule: the read takes the booking log, and the patch keeps it for the new round", () => {
  assert(RESCHEDULE_COLUMNS.split(",").map((c) => c.trim()).includes("attempts"));
  const now = new Date("2026-12-04T18:00:30.000Z");
  const r = row();
  const patch = reschedulePatch(r, { party_size: 4 }, 0, "2026-12-04", now);
  assertEquals(patch.attempts, keepForNewRound(asLog(r.attempts), now));
  const [kept] = patch.attempts as ReservationAttempt[];
  assertEquals([kept.result, kept.earlier_round, kept.outcome], ["superseded", true, SUPERSEDED_OUTCOME]);
  assertEquals(patch.party_size, 4);
  assertEquals(patch.state, "pending");
});

/** One ticket as the three tables hold it; reservation_write checks the
 *  guards against it under the "lock" and applies the parts. */
function fakeTicket(read: RescheduleRow) {
  const { attempts, ...ticket } = read;
  const db = { ticket: { ...ticket } as Record<string, unknown>, log: structuredClone(attempts) as unknown };
  const writes: Array<Record<string, unknown>> = [];
  /** Runs once, right after the first reservation_write is called and
   *  before it is applied: the call result that lands mid-reschedule. */
  let between: (() => void) | null = null;
  const holds = (g: SqlGuard) => {
    const actual = g.t === "attempt" ? (g.c === "log" ? db.log : null) : db.ticket[g.c === "status" ? "state" : g.c];
    return JSON.stringify(actual) === JSON.stringify(g.v);
  };
  const admin = {
    from(table: string) {
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select: () => q,
        eq: () => q,
        in: () => q,
        maybeSingle: () => q,
        then: (ok: (v: unknown) => unknown) => {
          const data = table === "reservations"
            ? structuredClone(db.ticket)
            : table === "reservation_calls"
            ? [{
              reservation_id: "t1",
              kind: "attempt",
              subkind: null,
              status: "running",
              attempts: 1,
              planned: 2,
              next_at: null,
              last_at: null,
              conversation_id: "conv-1",
              log: structuredClone(db.log),
              note: null,
              updated_at: "2026-12-04T18:01:00.000Z",
            }]
            : [];
          return Promise.resolve({ data, error: null }).then(ok);
        },
      };
      return q;
    },
    rpc(fn: string, args: Record<string, unknown>) {
      if (fn !== "reservation_write") return Promise.resolve({ data: null, error: { message: fn } });
      if (between) {
        between();
        between = null;
      }
      writes.push(structuredClone(args));
      const ok = (args.p_guards as SqlGuard[]).every(holds);
      if (ok) {
        const calls = args.p_calls as Record<string, Record<string, unknown>>;
        if (calls.attempt && "log" in calls.attempt) db.log = structuredClone(calls.attempt.log);
        const r = args.p_row as Record<string, unknown>;
        if ("status" in r) db.ticket.state = r.status;
      }
      return Promise.resolve({ data: ok, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, db, writes, landMidway: (f: () => void) => (between = f) };
}

Deno.test("reschedule: a call result written between the read and the write stays in the log, not superseded", async () => {
  const read = row();
  const t = fakeTicket(read);
  // The place's answer lands after the guest's read, before the write.
  t.landMidway(() => (t.db.log = [ANSWERED]));
  const res = await writeRescheduled(t.admin, "t1", read, { party_size: 4 }, 0, "2026-12-04");
  assert(res.ok);
  // The first write lost its compare-and-swap; the second carried the result.
  assertEquals(t.writes.length, 2);
  const log = t.db.log as ReservationAttempt[];
  assertEquals(log.length, 1);
  assertEquals(log[0].result, "no_answer");
  assertEquals(log[0].outcome, ANSWERED.outcome);
  assertEquals(log[0].earlier_round, true);
  assertEquals(t.db.ticket.state, "pending");
});

Deno.test("reschedule: with nothing landing in between it writes once, and the open call is closed as superseded", async () => {
  const read = row();
  const t = fakeTicket(read);
  const res = await writeRescheduled(t.admin, "t1", read, { party_size: 4 }, 0, "2026-12-04");
  assert(res.ok);
  assertEquals(t.writes.length, 1);
  assertEquals((t.db.log as ReservationAttempt[])[0].result, "superseded");
});

Deno.test("reschedule: a ticket that ended between the read and the write is refused, not reopened", async () => {
  const read = row();
  const t = fakeTicket(read);
  t.landMidway(() => {
    t.db.log = [{ ...ANSWERED, result: "declined" }];
    t.db.ticket.state = "declined";
  });
  const res = await writeRescheduled(t.admin, "t1", read, { party_size: 4 }, 0, "2026-12-04");
  assert(!res.ok);
  assertEquals(res.status, 409);
  assertEquals(t.db.ticket.state, "declined");
  assertEquals((t.db.log as ReservationAttempt[])[0].result, "declined");
});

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
  sameTerms,
  writeRescheduled,
} from "./reservation-reschedule.ts";
import { takeMove } from "./reservation-cap.ts";
import { asLog, keepForNewRound, SUPERSEDED_OUTCOME } from "./call-log.ts";
import type { ReservationAttempt } from "./reservation-shape.ts";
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
    party_size: 2,
    notes: null,
    time_window_minutes: 30,
    is_test: false,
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

Deno.test("reschedule: the window is the one picked with the move; a build that sends none asks the exact time", () => {
  const at = "2026-12-11T02:00:00.000Z";
  const window = (r: RescheduleRow, terms: Parameters<typeof reschedulePatch>[1]) =>
    reschedulePatch(r, terms, 0, "2026-12-04").time_window_minutes;
  assertEquals(window(row({ state: "confirmed" }), { reserved_at: at, time_window_minutes: 60 }), 60);
  assertEquals(window(row(), { reserved_at: at }), 0);
  assertEquals(window(row({ state: "confirmed" }), { party_size: 4 }), 0);
  assertEquals(window(row(), { party_size: 4 }), undefined);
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
        for (const k of ["reschedules_today", "reschedules_day"]) {
          if (k in r) db.ticket[k] = r[k];
        }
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
  const res = await writeRescheduled(t.admin, "t1", read, { party_size: 4 }, "2026-12-04");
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
  const res = await writeRescheduled(t.admin, "t1", read, { party_size: 4 }, "2026-12-04");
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
  const res = await writeRescheduled(t.admin, "t1", read, { party_size: 4 }, "2026-12-04");
  assert(!res.ok);
  assertEquals(res.status, 409);
  assertEquals(t.db.ticket.state, "declined");
  assertEquals((t.db.log as ReservationAttempt[])[0].result, "declined");
});

// MESITA-5890: two reschedules that read the ticket at once. The log and the
// state they read do not change, so only the count can tell them apart.
Deno.test("reschedule: two at once both land, the second built on the first", async () => {
  const today = "2026-12-04";
  const read = row({ attempts: [], reschedules_today: 1, reschedules_day: today });
  const t = fakeTicket(read);
  const results = await Promise.all([
    writeRescheduled(t.admin, "t1", read, { party_size: 4 }, today),
    writeRescheduled(t.admin, "t1", read, { party_size: 5 }, today),
  ]);
  assert(results.every((r) => r.ok));
  assertEquals(t.writes.length, 3);
  assertEquals(t.db.ticket.reschedules_today, 3);
  // The guard names the count and its day as read.
  const guards = t.writes[0].p_guards as SqlGuard[];
  assert(guards.some((g) => g.c === "reschedules_today" && g.v === 1));
  assert(guards.some((g) => g.c === "reschedules_day" && g.v === today));
});

Deno.test("sameTerms: a repeated change is the ticket as it stands; any new term is not", () => {
  const at = "2026-12-10T02:00:00+00:00";
  assert(sameTerms(row(), { reserved_at: at, party_size: 2, notes: null, time_window_minutes: 30 }));
  assert(!sameTerms(row(), { reserved_at: "2026-12-10T03:00:00.000Z" }));
  assert(!sameTerms(row(), { reserved_at: at, party_size: 3 }));
  assert(!sameTerms(row(), { notes: "window" }));
  assert(!sameTerms(row(), { time_window_minutes: 0 }));
});

// MESITA-7258: a change is one of the month's reservations.
Deno.test("takeMove: past the cap it is refused, and an unread count refuses too", async () => {
  const db = (answer: { data: unknown; error: unknown }) => {
    const calls: Array<Record<string, unknown>> = [];
    const admin = {
      from: (table: string) => {
        const q = {
          select: () => q,
          eq: () => q,
          maybeSingle: () => Promise.resolve({ data: table === "app_limits" ? { max: 10, enabled: true } : {}, error: null }),
        };
        return q;
      },
      rpc: (_fn: string, args: Record<string, unknown>) => {
        calls.push(args);
        return Promise.resolve(answer);
      },
    } as unknown as SupabaseClient;
    return { admin, calls };
  };
  const ok = db({ data: { ok: true }, error: null });
  const took = await takeMove(ok.admin, "c1", new Date("2026-12-17T12:00:00Z"));
  assertEquals(took.refusal, null);
  assertEquals([ok.calls[0].p_cap, ok.calls[0].p_month_start], [10, "2026-12-01T06:00:00.000Z"]);
  const full = await takeMove(db({ data: { ok: false, code: "reservation_limit_reached", limit: 10 }, error: null }).admin, "c1");
  assertEquals(full.refusal?.status, 409);
  const broken = await takeMove(db({ data: null, error: { message: "boom" } }).admin, "c1");
  assertEquals(broken.refusal?.status, 500);
});

Deno.test("reschedule: a count left from an earlier day starts over at one, and still guards its day", async () => {
  const read = row({ attempts: [], reschedules_today: 3, reschedules_day: "2026-12-03" });
  const t = fakeTicket(read);
  const first = await writeRescheduled(t.admin, "t1", read, { party_size: 4 }, "2026-12-04");
  assert(first.ok);
  assertEquals(t.db.ticket.reschedules_today, 1);
  assertEquals(t.db.ticket.reschedules_day, "2026-12-04");
  // A second one that read the same stale row fails its guard, re-reads, and
  // counts as today's second.
  const second = await writeRescheduled(t.admin, "t1", read, { party_size: 5 }, "2026-12-04");
  assert(second.ok);
  assertEquals(t.db.ticket.reschedules_today, 2);
});

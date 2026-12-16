// MESITA-5851: the booking leg's two "never rang" paths. A call held by the
// daily place-call cap, or kept from being placed by our own outage, is taken
// back out of the log: it must not cost a full log its oldest row. And a try
// either path would park past the give-up line ends the reservation at once
// instead of being written as scheduled for the sweep to end a minute later.
//
// runIntents runs against an in-memory Supabase (reservation_write and the
// place-call meter as RPCs, the place and the re-read as rows) and a stubbed
// ElevenLabs (the line list and the outbound call).

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { runIntents } from "./call-legs.ts";
import { guardedRecord, OrphanedRunError } from "./call-leg-io.ts";
import { runCancelNotice } from "./call-leg-notice.ts";
import { RETRY_SEED } from "./reservations-config.ts";
import { LOG_CAP } from "./call-log.ts";
import type { ReservationAttempt } from "./reservation-shape.ts";
import type { ReservationOutcome } from "./reservation-notification.ts";
import { reservationFromNumber } from "../integrations/elevenlabs/elevenlabs.ts";

type Write = { p_row: Record<string, unknown>; p_calls: Record<string, Record<string, unknown>> };

/** The ticket's writes, in order, and a meter that answers `meter`. */
function fakeAdmin(meter: number, reservationsEnabled = true, placeState = "active") {
  const writes: Write[] = [];
  const rows: Record<string, unknown> = {
    places: { state: placeState, closed_at: null, reservations_enabled: reservationsEnabled, phone: "+525511112222", hours: null, timezone: "America/Mexico_City", lng: -99.1 },
    reservations: { id: "t1" },
  };
  const admin = {
    from(table: string) {
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select: () => q,
        eq: () => q,
        maybeSingle: () => q,
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows[table] ?? null, error: null }).then(ok),
      };
      return q;
    },
    rpc(fn: string, args: Record<string, unknown>) {
      if (fn === "reservation_write") {
        writes.push(structuredClone(args) as unknown as Write);
        return Promise.resolve({ data: true, error: null });
      }
      if (fn === "reservation_call_counter_bump") return Promise.resolve({ data: meter, error: null });
      if (fn === "reservation_call_counter_release") return Promise.resolve({ data: 0, error: null });
      return Promise.resolve({ data: null, error: { message: `unexpected rpc ${fn}` } });
    },
  } as unknown as SupabaseClient;
  return { admin, writes };
}

/** ElevenLabs answers the line list, and the outbound call with `status`. */
let outboundCalls = 0;

async function withElevenLabs<T>(outboundStatus: number, body: () => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch;
  const realKey = Deno.env.get("ELEVENLABS_KEY");
  Deno.env.set("ELEVENLABS_KEY", "sk_test_only");
  globalThis.fetch = ((input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith("/v1/convai/phone-numbers")) {
      return Promise.resolve(
        new Response(JSON.stringify([{ phone_number: reservationFromNumber(), phone_number_id: "line-1" }])),
      );
    }
    if (url.endsWith("/v1/convai/twilio/outbound-call")) {
      outboundCalls++;
      return Promise.resolve(
        new Response(
          JSON.stringify(outboundStatus === 200 ? { conversation_id: "conv-new" } : { detail: "busy" }),
          { status: outboundStatus },
        ),
      );
    }
    return Promise.reject(new Error(`unexpected fetch ${url}`));
  }) as typeof fetch;
  try {
    return await body();
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) Deno.env.delete("ELEVENLABS_KEY");
    else Deno.env.set("ELEVENLABS_KEY", realKey);
  }
}

/** A log already at the cap: rows 1…30, every one closed. */
const fullLog = (): ReservationAttempt[] =>
  Array.from({ length: LOG_CAP }, (_, i) => ({
    n: i + 1,
    started_at: new Date(Date.now() - (LOG_CAP - i) * 3600_000).toISOString(),
    conversation_id: `conv-${i + 1}`,
    result: "no_answer",
    ended_at: new Date(Date.now() - (LOG_CAP - i) * 3600_000 + 60_000).toISOString(),
  }));

async function run(
  opts: {
    meter: number;
    outboundStatus: number;
    reservedInMin: number;
    reservationsEnabled?: boolean;
    placeState?: string;
    consumerNotify?: string;
  },
) {
  const { admin, writes } = fakeAdmin(opts.meter, opts.reservationsEnabled ?? true, opts.placeState);
  const notified: ReservationOutcome[] = [];
  await withElevenLabs(opts.outboundStatus, () =>
    runIntents({
      admin,
      reservationId: "t1",
      attemptsPlanned: 6,
      retry: RETRY_SEED,
      attemptsDone: 2,
      priorAttempts: fullLog(),
      placeHours: null,
      placeTz: "America/Mexico_City",
      reservedAtIso: new Date(Date.now() + opts.reservedInMin * 60_000).toISOString(),
      businessNumber: "+525511112222",
      bookerAgentId: "agent-a1",
      legVars: {
        placeName: "Lugar",
        guestName: "Ada",
        referenceCode: "12345678",
        partySize: 2,
        dateEs: "sábado 2 de agosto",
        timeEs: "8:30 p.m.",
        specialRequests: "",
        runId: "run-a",
        placeNotes: "",
      },
      runId: "run-a",
      projectId: "p1",
      outageRetries: 0,
      placeCallCap: 10,
      modificationOfIso: null,
      consumerNotify: opts.consumerNotify ?? "app",
      notify: (o) => {
        notified.push(o);
        return Promise.resolve();
      },
    }));
  const last = writes[writes.length - 1];
  const log = last.p_calls.attempt.log as ReservationAttempt[];
  return { writes, last, log, notified };
}

const TWO_DAYS = 2 * 1440;

Deno.test("a full log keeps its oldest row when the daily place-call cap holds the call back", async () => {
  const { last, log, notified } = await run({ meter: 11, outboundStatus: 200, reservedInMin: TWO_DAYS });
  assertEquals(last.p_calls.attempt.status, "scheduled");
  assertEquals(last.p_calls.attempt.attempts, 2);
  assertEquals(log.length, LOG_CAP);
  assertEquals(log[0].n, 1);
  assertEquals(log.map((e) => e.result).includes("dialing"), false);
  assertEquals(notified, []);
});

Deno.test("a full log keeps its oldest row when our own outage keeps the call from being placed", async () => {
  const { last, log, notified } = await run({ meter: 1, outboundStatus: 503, reservedInMin: TWO_DAYS });
  assertEquals(last.p_calls.attempt.status, "scheduled");
  assertEquals(last.p_calls.attempt.attempts, 2);
  assertEquals(log.length, LOG_CAP);
  assertEquals(log[0].n, 1);
  assertEquals(log.map((e) => e.result).includes("dialing"), false);
  assertEquals(notified, []);
});

Deno.test("a call that is placed still caps the log: the oldest row gives way to it", async () => {
  const { last, log } = await run({ meter: 1, outboundStatus: 200, reservedInMin: TWO_DAYS });
  assertEquals(last.p_calls.attempt.conversation_id, "conv-new");
  assertEquals(log.length, LOG_CAP);
  assertEquals(log[0].n, 2);
  assertEquals(log[log.length - 1].result, "ringing");
});

Deno.test("a daily-cap hold that would ring past the give-up line ends the reservation at once", async () => {
  // The held call rings in 6 h; the table is in 3 h.
  const { last, log, notified } = await run({ meter: 11, outboundStatus: 200, reservedInMin: 180 });
  assertEquals(last.p_row.status, "unresolved");
  assertEquals(last.p_calls.attempt.status, "exhausted");
  assertEquals(last.p_calls.attempt.next_at, null);
  assertEquals(last.p_calls.attempt.attempts, 2);
  const note = String(last.p_calls.attempt.note);
  assert(note.startsWith("intent 3: daily place-call cap (10) reached — the table's time would pass"), note);
  assertEquals(log.length, LOG_CAP);
  assertEquals(notified, ["unresolved"]);
});

Deno.test("an outage retry that would ring past the give-up line ends the reservation at once", async () => {
  // The retry rings in 12–18 min; the line is 2 h before a table 2 h 5 min away.
  const { last, log, notified } = await run({ meter: 1, outboundStatus: 503, reservedInMin: 125 });
  assertEquals(last.p_row.status, "unresolved");
  assertEquals(last.p_calls.attempt.status, "exhausted");
  assertEquals(last.p_calls.attempt.attempts, 2);
  const note = String(last.p_calls.attempt.note);
  assert(note.startsWith("intent 3: not placed (HTTP 503) — the next try would ring less than 120 min"), note);
  assertEquals(log.length, LOG_CAP);
  assertEquals(log[0].n, 1);
  assertEquals(notified, ["unresolved"]);
});

// MESITA-5920: a launch dead end rings a guest who chose "Reservation not
// possible · App + call", like an end a call's result decides; an app guest
// is only told in the app.
Deno.test("a launch dead end schedules a2's not_booked call for an App + call guest, none for an app guest", async () => {
  const called = await run({
    meter: 0,
    outboundStatus: 200,
    reservedInMin: TWO_DAYS,
    reservationsEnabled: false,
    consumerNotify: "call",
  });
  assertEquals(called.last.p_row.status, "unresolved");
  assertEquals(called.last.p_calls.callback.status, "scheduled");
  assertEquals(called.last.p_calls.callback.attempts, 0);
  const at = Date.parse(String(called.last.p_calls.callback.next_at));
  assert(at < Date.now() + TWO_DAYS * 60_000, "the call rings before the table");
  assertEquals(called.notified, ["unresolved"]);

  const app = await run({
    meter: 0,
    outboundStatus: 200,
    reservedInMin: TWO_DAYS,
    reservationsEnabled: false,
    consumerNotify: "app",
  });
  assertEquals(app.last.p_row.status, "unresolved");
  assertEquals(app.last.p_calls.callback.status, "skipped");
  assertEquals(app.last.p_calls.callback.next_at, null);
});

// MESITA-6188: only a lost run_id guard orphans a run. A database error after
// the call was placed is retried, then thrown as itself, never as a lost run
// (which would stop the runner and let the place be dialled again).
function guardAdmin(answers: Array<{ data: unknown; error: { message: string; code?: string } | null }>) {
  let n = 0;
  const admin = {
    rpc: () => Promise.resolve(answers[Math.min(n++, answers.length - 1)]),
    from: () => {
      // deno-lint-ignore no-explicit-any
      const q: any = { select: () => q, eq: () => q, maybeSingle: () => q, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: { id: "t1" }, error: null }).then(ok) };
      return q;
    },
  } as unknown as SupabaseClient;
  return { admin, calls: () => n };
}

Deno.test("guardedRecord: a lost guard (zero rows) orphans the run at once", async () => {
  const g = guardAdmin([{ data: false, error: null }]);
  let err: unknown;
  try {
    await guardedRecord(g.admin, "t1", "run-a", { last_call_state: "x" });
  } catch (e) {
    err = e;
  }
  assert(err instanceof OrphanedRunError);
  assertEquals(g.calls(), 1);
});

Deno.test("guardedRecord: a database error is retried and lands; it never orphans the run", async () => {
  const g = guardAdmin([{ data: null, error: { message: "connection reset" } }, { data: true, error: null }]);
  await guardedRecord(g.admin, "t1", "run-a", { last_call_state: "x" });
  assertEquals(g.calls(), 2);
});

Deno.test("guardedRecord: a database error that persists is thrown as itself, not as a lost run", async () => {
  const g = guardAdmin([{ data: null, error: { message: "connection reset" } }]);
  let err: unknown;
  try {
    await guardedRecord(g.admin, "t1", "run-a", { last_call_state: "x", last_conversation_id: "conv-9" });
  } catch (e) {
    err = e;
  }
  assert(err instanceof Error && !(err instanceof OrphanedRunError));
  assertEquals(g.calls(), 3);
});

// MESITA-6605: an archived or Google-closed place keeps its switch and number;
// the booking leg must not ring it (a paid call to a deleted business).
for (const placeState of ["archived", "paused"]) {
  Deno.test(`a place in state ${placeState} is never called: the ticket ends as Reservations off`, async () => {
    outboundCalls = 0;
    const { last } = await run({ meter: 1, outboundStatus: 200, reservedInMin: TWO_DAYS, placeState });
    assertEquals(outboundCalls, 0);
    assert(
      JSON.stringify(last).includes("Reservations is off"),
      JSON.stringify(last.p_calls),
    );
  });
}

// MESITA-6605: a place-side notice (here offer_taken) to a place archived or
// closed since the ticket was made is skipped, never placed.
for (const placeState of ["archived", "paused"]) {
  Deno.test(`a place-side notice to a place in state ${placeState} is skipped: no call`, async () => {
    outboundCalls = 0;
    const { admin, writes } = fakeAdmin(1, true, placeState);
    await withElevenLabs(200, () =>
      runCancelNotice({
        admin,
        reservationId: "t1",
        runId: "run-a",
        key: "sk_test_only",
        kind: "offer_taken",
        attemptsDone: 0,
        priorLog: [],
        outageRetries: 0,
        toNumber: "+525511112222",
        agentId: "agent-a1",
        legVars: {
          placeName: "Lugar",
          guestName: "Ada",
          referenceCode: "12345678",
          partySize: 2,
          dateEs: "sábado 2 de agosto",
          timeEs: "8:30 p.m.",
          specialRequests: "",
          runId: "run-a",
          placeNotes: "",
        },
        placeTz: "America/Mexico_City",
        reservedAtIso: new Date(Date.now() + TWO_DAYS * 60_000).toISOString(),
        projectId: "p1",
        placeCallCap: 10,
        guestNotify: "app",
        placeContext: "offer_taken",
      }));
    assertEquals(outboundCalls, 0);
    const last = writes[writes.length - 1];
    assert(JSON.stringify(last).includes("no longer listed"), JSON.stringify(last));
  });
}

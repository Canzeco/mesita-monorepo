// MESITA-3618: calls end by message. Pins the three things that keep a
// booking from being lost or a place from being rung twice: the webhook's
// signature gate, an outcome that applies exactly once, and a placed call the
// cron never redials while its result can still arrive (an unread result
// counts as an unanswered attempt, MESITA-5561).

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  applyCallResult,
  decideLegOutcome,
  type OutcomeStore,
} from "./reservation-call-outcome.ts";
import {
  GIVE_UP,
  giveUp,
  hadUnreadCall,
  INITIATION_FAILURE,
  readConversation,
  unreadCallNote,
} from "./call-result.ts";
import { type OutcomePlace, type OutcomeTicket } from "./call-outcome-legs.ts";
import { inFlightStep, owedCallStep, reaperTakes } from "./call-outcome-sweep.ts";
import { signElevenPayload, verifyElevenSignature } from "./call-signature.ts";
import { OUTAGE_MAX_RETRIES } from "./reservation-run.ts";
import { RETRY_SEED } from "./reservations-config.ts";
import type { ReservationOutcome } from "./reservation-notification.ts";
import { validateReservationPatch } from "./reservation-validate.ts";
import { noticeGate } from "./call-launch-gates.ts";

// ── Signature ──────────────────────────────────────────────────────────────

const SECRET = "wsec_test_only";
const BODY = JSON.stringify({
  type: "post_call_transcription",
  data: { conversation_id: "conv_1" },
});
const NOW = 1_800_000_000;

Deno.test("signature: a body ElevenLabs signed passes", async () => {
  const header = await signElevenPayload(SECRET, BODY, NOW - 5);
  assertEquals(await verifyElevenSignature(BODY, header, SECRET, NOW), {
    ok: true,
  });
});

Deno.test("signature: a wrong secret, a changed body or a malformed header is bad_signature", async () => {
  const header = await signElevenPayload("other_secret", BODY, NOW);
  assertEquals(await verifyElevenSignature(BODY, header, SECRET, NOW), {
    ok: false,
    code: "bad_signature",
  });
  const good = await signElevenPayload(SECRET, BODY, NOW);
  assertEquals(await verifyElevenSignature(BODY + " ", good, SECRET, NOW), {
    ok: false,
    code: "bad_signature",
  });
  assertEquals(await verifyElevenSignature(BODY, null, SECRET, NOW), {
    ok: false,
    code: "bad_signature",
  });
  assertEquals(await verifyElevenSignature(BODY, "t=abc,v0=zz", SECRET, NOW), {
    ok: false,
    code: "bad_signature",
  });
});

Deno.test("signature: a good signature older than 30 minutes is stale_event", async () => {
  const header = await signElevenPayload(SECRET, BODY, NOW - 31 * 60);
  assertEquals(await verifyElevenSignature(BODY, header, SECRET, NOW), {
    ok: false,
    code: "stale_event",
  });
  const edge = await signElevenPayload(SECRET, BODY, NOW - 29 * 60);
  assertEquals(await verifyElevenSignature(BODY, edge, SECRET, NOW), {
    ok: true,
  });
});

Deno.test("signature: a timestamp far in the future is stale_event too", async () => {
  const header = await signElevenPayload(SECRET, BODY, NOW + 31 * 60);
  assertEquals(await verifyElevenSignature(BODY, header, SECRET, NOW), {
    ok: false,
    code: "stale_event",
  });
  const skew = await signElevenPayload(SECRET, BODY, NOW + 60);
  assertEquals(await verifyElevenSignature(BODY, skew, SECRET, NOW), { ok: true });
});

// ── An in-memory ticket table ──────────────────────────────────────────────

function placedBooking(over: Partial<OutcomeTicket> = {}): OutcomeTicket {
  return {
    id: "t1",
    consumer_id: "c1",
    reference_code: "12345678",
    reserved_at: new Date(Date.now() + 2 * 86400_000).toISOString(),
    state: "pending",
    place_id: "p1",
    run_id: "run-a",
    claimed_at: new Date(Date.now() - 2 * 60_000).toISOString(),
    attempts: [{
      n: 1,
      started_at: new Date().toISOString(),
      conversation_id: "conv_1",
      result: "ringing",
    }],
    call_attempts: 1,
    attempts_planned: 2,
    attempts_state: "running",
    last_conversation_id: "conv_1",
    callback_state: "none",
    callback_conversation_id: null,
    callback_attempts: 0,
    notice_kind: null,
    notice_state: "none",
    notice_attempts: 0,
    notice_conversation_id: null,
    reminder_state: "idle",
    reminder_conversation_id: null,
    outage_retries: 0,
    modification_of: null,
    consumer_notify: "call",
    reported_verdict: null,
    outcome_note: null,
    ...over,
  };
}

function memoryStore(
  row: OutcomeTicket,
  place: OutcomePlace = { name: "Lugar", hours: null, lng: -99.1 },
  lead = 120,
) {
  const table = { row: { ...row } as Record<string, unknown> };
  const notified: ReservationOutcome[] = [];
  const kicked: string[] = [];
  const store: OutcomeStore = {
    findByConversation(id) {
      const r = table.row;
      const hit = [
        r.last_conversation_id,
        r.callback_conversation_id,
        r.notice_conversation_id,
        r
          .reminder_conversation_id,
      ].includes(id);
      return Promise.resolve(
        hit ? (structuredClone(r) as OutcomeTicket) : null,
      );
    },
    place: () => Promise.resolve(place),
    retry: () => Promise.resolve({ ...RETRY_SEED, expireBeforeMinutes: lead }),
    write(id, patch, match) {
      // The production store goes through writeReservation: every patch the
      // door decides must pass the same validator.
      const v = validateReservationPatch(patch);
      if (!v.ok) throw new Error(`invalid patch: ${v.error}`);
      if (table.row.id !== id) return Promise.resolve(false);
      for (const [k, v] of Object.entries(match)) {
        if (table.row[k] !== v) return Promise.resolve(false);
      }
      table.row = { ...table.row, ...structuredClone(patch) };
      return Promise.resolve(true);
    },
    notify: (_t, _p, outcome) => {
      notified.push(outcome);
      return Promise.resolve();
    },
    kickCallback: (id) => {
      kicked.push(id);
      return Promise.resolve();
    },
  };
  return { store, table, notified, kicked };
}

const DONE_SUCCESS = readConversation({
  status: "done",
  transcript: [{ role: "agent", message: "Hola" }, {
    role: "user",
    message: "Sí, claro",
  }],
  analysis: { call_successful: "success" },
  metadata: { call_duration_secs: 70 },
});

// ── Idempotent apply ───────────────────────────────────────────────────────

Deno.test("a spent platform outage ends the booking and tells the guest (MESITA-4144)", () => {
  const killed = readConversation({
    status: "failed",
    metadata: { error: { code: 1002 } },
  });
  const d = decideLegOutcome(
    "book",
    placedBooking({
      outage_retries: OUTAGE_MAX_RETRIES,
      consumer_notify: "app",
    }),
    killed,
    null,
  );
  assertEquals(d.patch.state, "unresolved");
  assertEquals(d.patch.attempts_state, "exhausted");
  assertEquals(d.notify, "unresolved");
});

Deno.test("apply: a place's yes confirms once; a second delivery changes nothing", async () => {
  const { store, table, notified, kicked } = memoryStore(
    placedBooking({ reported_verdict: "confirmed" }),
  );
  const first = await applyCallResult(store, "conv_1", DONE_SUCCESS);
  assertEquals(first.applied, true);
  assertEquals(table.row.state, "confirmed");
  assertEquals(table.row.attempts_state, "answered");
  assertEquals(table.row.callback_state, "skipped"); // a confirmed table is told in the app, never by a call
  assertEquals(notified, ["confirmed"]);
  assertEquals(kicked, []);

  const snapshot = structuredClone(table.row);
  const second = await applyCallResult(store, "conv_1", DONE_SUCCESS);
  assertEquals(second, { applied: false, reason: "not_awaiting" });
  assertEquals(table.row, snapshot);
  assertEquals(notified, ["confirmed"]);
  assertEquals(kicked, []);
});

Deno.test("apply: a guest who asked for a call on confirmation gets a2, kicked now (MESITA-4187)", async () => {
  const { store, table, notified, kicked } = memoryStore(
    placedBooking({ reported_verdict: "confirmed", confirm_notify: "call" }),
  );
  // Noon at the place, a callable hour whatever the wall clock says.
  const first = await applyCallResult(store, "conv_1", DONE_SUCCESS, new Date("2026-12-07T18:00:00Z"));
  assertEquals(first.applied, true);
  assertEquals(table.row.state, "confirmed");
  assertEquals(table.row.callback_state, "scheduled");
  assertEquals(table.row.consumer_confirmed_at ?? null, null); // the call acknowledges it
  assertEquals(notified, ["confirmed"]); // the app still tells them
  assertEquals(kicked, ["t1"]);
});

Deno.test("apply: a1's reported verdict wins over the analysis", async () => {
  const { store, table, notified } = memoryStore(
    placedBooking({ reported_verdict: "declined" }),
  );
  await applyCallResult(store, "conv_1", DONE_SUCCESS);
  assertEquals(table.row.state, "declined");
  assertEquals(notified, ["declined"]);
});

Deno.test("apply: a run that moved on (rotated run_id) is not overwritten", async () => {
  const m = memoryStore(placedBooking());
  // The guest rescheduled mid-call: a new claim rotated run_id.
  const originalFind = m.store.findByConversation;
  m.store.findByConversation = async (id) => {
    const t = await originalFind(id);
    m.table.row.run_id = "run-b";
    return t;
  };
  const res = await applyCallResult(m.store, "conv_1", DONE_SUCCESS);
  assertEquals(res, { applied: false, reason: "lost_race" });
  assertEquals(m.table.row.attempts_state, "running");
});

Deno.test("apply: an unknown conversation (an inbound a3/a4 call) is ignored", async () => {
  const { store } = memoryStore(placedBooking());
  assertEquals(await applyCallResult(store, "conv_other", DONE_SUCCESS), {
    applied: false,
    reason: "unknown_conversation",
  });
});

Deno.test("apply: no answer on intent 1 of 2 parks the ticket; on 2 of 2 it is unreachable", async () => {
  const one = memoryStore(placedBooking());
  await applyCallResult(one.store, "conv_1", INITIATION_FAILURE);
  assertEquals(one.table.row.attempts_state, "scheduled");
  assertEquals(one.table.row.state, "pending");

  const two = memoryStore(placedBooking({ call_attempts: 2 }));
  await applyCallResult(two.store, "conv_1", INITIATION_FAILURE);
  assertEquals(two.table.row.state, "unreachable");
  assertEquals(two.notified, ["unreachable"]);
});

Deno.test("no answer on intent 2 of 6 at a closed place parks until 30 min after it opens (MESITA-5563)", () => {
  // Monday 2026-08-10, 09:00 in Mexico City; the place opens at 13:00.
  const now = new Date(Date.UTC(2026, 7, 10, 15, 0));
  const place = {
    name: "Lugar",
    hours: { monday: [{ open: "13:00", close: "22:00" }] },
    lng: -99.1,
  };
  const ticket = (reservedAt: string) =>
    placedBooking({
      call_attempts: 2,
      attempts_planned: 6,
      reserved_at: reservedAt,
    });

  const tonight = decideLegOutcome(
    "book",
    ticket("2026-08-11T02:00:00.000Z"),
    INITIATION_FAILURE,
    place,
    now,
  );
  assertEquals(tonight.patch.attempts_state, "scheduled");
  assertEquals(tonight.patch.next_attempt_at, "2026-08-10T19:30:00.000Z"); // 13:30 local
  assertEquals(tonight.patch.state, undefined);

  // A noon table is over before the place opens: nothing is left to try.
  const noon = decideLegOutcome(
    "book",
    ticket("2026-08-10T18:00:00.000Z"),
    INITIATION_FAILURE,
    place,
    now,
  );
  assertEquals(noon.patch.state, "unreachable");
  assertEquals(noon.notify, "unreachable");
});

// ── No try is parked that cannot ring in time (MESITA-5640) ────────────────
// A ticket left Pending with no call coming is a dead end a build cannot
// catch: the guest reads Pending for hours and the place is never rung.

// The place opens at 13:00 every day; Mexico City is UTC−6.
const OPENS_AT_ONE = {
  name: "Lugar",
  hours: {
    monday: [{ open: "13:00", close: "22:00" }],
    tuesday: [{ open: "13:00", close: "22:00" }],
  },
  lng: -99.1,
};
// Monday 2026-08-10, 23:05 in Mexico City: try 2 just rang out.
const AFTER_TRY_TWO = new Date(Date.UTC(2026, 7, 11, 5, 5));
const twoTries = (reservedAt: string, over: Partial<OutcomeTicket> = {}) =>
  placedBooking({
    call_attempts: 2,
    attempts_planned: 6,
    reserved_at: reservedAt,
    consumer_notify: "app",
    ...over,
  });

Deno.test("apply: booked while closed for a table too soon after opening, try 2 unanswered ends it at once and tells the guest", async () => {
  // Table tomorrow at 14:00. Try 3 would ring at 13:30, past the line at
  // 12:00 (2 hours before the table), where the sweep would end the ticket.
  const s = memoryStore(twoTries("2026-08-11T20:00:00.000Z"), OPENS_AT_ONE);
  const res = await applyCallResult(
    s.store,
    "conv_1",
    INITIATION_FAILURE,
    AFTER_TRY_TWO,
  );
  assertEquals(res.applied, true);
  assertEquals(s.table.row.state, "unreachable");
  assertEquals(s.table.row.attempts_state, "exhausted");
  assertEquals(s.table.row.next_attempt_at, null);
  assertEquals(s.notified, ["unreachable"]);
  // The note counts the calls made (2), not the maximum (6).
  assertEquals(
    s.table.row.last_call_state,
    "no answer after 2 intents — the next try would ring less than 120 min before the table's time",
  );
});

Deno.test("apply: a try that falls before the expiry line is still parked, and one on the line is not", async () => {
  // Table tomorrow at 20:00: try 3 at 13:30 is well before the line at 18:00.
  const early = memoryStore(twoTries("2026-08-12T02:00:00.000Z"), OPENS_AT_ONE);
  await applyCallResult(
    early.store,
    "conv_1",
    INITIATION_FAILURE,
    AFTER_TRY_TWO,
  );
  assertEquals(early.table.row.state, "pending");
  assertEquals(early.table.row.attempts_state, "scheduled");
  assertEquals(early.table.row.next_attempt_at, "2026-08-11T19:30:00.000Z");
  assertEquals(early.notified, []);

  // Table at 15:30: try 3 at 13:30 sits exactly on the line. The sweep that
  // would wake it expires it first, so it is not parked either.
  const onLine = memoryStore(
    twoTries("2026-08-11T21:30:00.000Z"),
    OPENS_AT_ONE,
  );
  await applyCallResult(
    onLine.store,
    "conv_1",
    INITIATION_FAILURE,
    AFTER_TRY_TWO,
  );
  assertEquals(onLine.table.row.state, "unreachable");

  // The lead is the number on Admin › Reservations: at 60 minutes a 15:00
  // table keeps its 13:30 try (the line is 14:00).
  const shortLead = memoryStore(
    twoTries("2026-08-11T21:00:00.000Z"),
    OPENS_AT_ONE,
    60,
  );
  await applyCallResult(
    shortLead.store,
    "conv_1",
    INITIATION_FAILURE,
    AFTER_TRY_TWO,
  );
  assertEquals(shortLead.table.row.attempts_state, "scheduled");
});

Deno.test("apply: try 2 is still parked inside the lead; only the table's time stops it", async () => {
  // Asked at 21:00, the place open, for a table 40 minutes away: try 1 rang
  // out, try 2 rings 15 minutes later.
  const asked = new Date(Date.UTC(2026, 7, 11, 3, 0));
  const first = (reservedAt: string) =>
    memoryStore(placedBooking({ call_attempts: 1, attempts_planned: 2, reserved_at: reservedAt }), OPENS_AT_ONE);
  const s = first("2026-08-11T03:40:00.000Z");
  await applyCallResult(s.store, "conv_1", INITIATION_FAILURE, asked);
  assertEquals(s.table.row.attempts_state, "scheduled");
  assertEquals(s.table.row.next_attempt_at, "2026-08-11T03:15:00.000Z");
  // A table 10 minutes away is over before try 2 could ring.
  const late = first("2026-08-11T03:10:00.000Z");
  await applyCallResult(late.store, "conv_1", INITIATION_FAILURE, asked);
  assertEquals(late.table.row.state, "unreachable");
});

// The last call of a round ends the ticket as `unreachable`, which the guest
// reads as Cancelled, the place did not answer (MESITA-7159).
Deno.test("apply: nobody answers call 2 of 2: the ticket ends unreachable and the guest is told", async () => {
  const s = memoryStore(
    placedBooking({ call_attempts: 2, attempts_planned: 2, reserved_at: "2026-08-12T02:00:00.000Z" }),
    OPENS_AT_ONE,
  );
  await applyCallResult(s.store, "conv_1", INITIATION_FAILURE, AFTER_TRY_TWO);
  assertEquals(s.table.row.state, "unreachable");
  assertEquals(s.table.row.next_attempt_at, null);
  assertEquals(s.notified, ["unreachable"]);
});

Deno.test("an unread call or nobody who books, with the next try past the line, ends at once too", () => {
  const t = twoTries("2026-08-11T20:00:00.000Z");
  const unread = decideLegOutcome(
    "book",
    t,
    giveUp("status in-progress never final"),
    OPENS_AT_ONE,
    AFTER_TRY_TWO,
  );
  assertEquals(unread.patch.state, "unresolved");
  assertEquals(unread.notify, "unresolved");
  assert(
    String(unread.patch.last_call_state).includes(
      "less than 120 min before the table's time",
    ),
  );

  const nobody = decideLegOutcome(
    "book",
    { ...t, reported_verdict: "unreachable" },
    DONE_SUCCESS,
    OPENS_AT_ONE,
    AFTER_TRY_TWO,
  );
  assertEquals(nobody.patch.state, "unreachable");
  assertEquals(nobody.patch.next_attempt_at, null);
});

Deno.test("apply: a guest call that was answered closes the callback leg", async () => {
  const { store, table } = memoryStore(placedBooking({
    state: "confirmed",
    attempts_state: "answered",
    callback_state: "ringing",
    callback_conversation_id: "conv_g",
  }));
  const res = await applyCallResult(store, "conv_g", DONE_SUCCESS);
  assertEquals(res.applied && res.leg, "callback");
  assertEquals(table.row.callback_state, "answered");
});

// ── No redial after a placed call ──────────────────────────────────────────

Deno.test("no redial: the reaper never takes a placed call, only one that never dialed", () => {
  const placed = placedBooking() as unknown as Record<string, unknown>;
  assertEquals(reaperTakes(placed), false);
  assertEquals(reaperTakes({ ...placed, last_conversation_id: null }), true);
  assertEquals(
    reaperTakes({
      attempts_state: "answered",
      callback_state: "ringing",
      callback_conversation_id: "x",
    }),
    false,
  );
  assertEquals(reaperTakes({ callback_state: "calling" }), true);
  assertEquals(
    reaperTakes({ notice_state: "running", notice_conversation_id: "x" }),
    false,
  );
  assertEquals(
    reaperTakes({ reminder_state: "ringing", reminder_conversation_id: "x" }),
    false,
  );
});

Deno.test("unread: a call given up on attempt 1 of 2 goes to attempt 2, with why on the note (MESITA-5561)", async () => {
  const silent = memoryStore(placedBooking());
  const res = await applyCallResult(
    silent.store,
    "conv_1",
    giveUp("read failed: conversation HTTP 404"),
  );
  assertEquals(res.applied && res.state, "scheduled");
  const row = silent.table.row;
  assertEquals(row.state, "pending");
  assertEquals(row.attempts_state, "scheduled");
  assertEquals(row.claimed_at, null);
  assert(
    typeof row.next_attempt_at === "string" &&
      Date.parse(row.next_attempt_at) > Date.now(),
  );
  assertEquals(
    (row.attempts as Array<{ result: string }>)[0].result,
    "unknown",
  );
  assert(
    String(row.last_call_state).includes("read failed: conversation HTTP 404"),
  );
  assert(String(row.last_call_state).includes("counted as no answer"));
  assertEquals(silent.notified, []);
  assert(hadUnreadCall(row.attempts as Array<{ result: string }>));
});

Deno.test("unread: a call given up on the last attempt, or too close to the table, ends unresolved", async () => {
  const last = memoryStore(placedBooking({ call_attempts: 2 }));
  await applyCallResult(
    last.store,
    "conv_1",
    giveUp("status in-progress never final"),
  );
  assertEquals(last.table.row.attempts_state, "exhausted");
  assertEquals(last.table.row.state, "unresolved");
  assert(String(last.table.row.last_call_state).includes("attempts spent"));
  assertEquals(last.notified, ["unresolved"]);

  const late = memoryStore(
    placedBooking({
      reserved_at: new Date(Date.now() + 2 * 60_000).toISOString(),
    }),
  );
  await applyCallResult(late.store, "conv_1", GIVE_UP);
  assertEquals(late.table.row.state, "unresolved");
  assert(
    String(late.table.row.last_call_state).includes(
      "the table's time would pass",
    ),
  );
});

Deno.test("unread: an answered call with no verdict from a1 goes to attempt 2; on the last one it ends", async () => {
  const one = memoryStore(placedBooking());
  await applyCallResult(one.store, "conv_1", DONE_SUCCESS);
  assertEquals(one.table.row.state, "pending");
  assertEquals(one.table.row.attempts_state, "scheduled");
  assertEquals(one.table.row.claimed_at, null);
  assertEquals(
    (one.table.row.attempts as Array<{ result: string }>)[0].result,
    "no_verdict",
  );
  assert(
    String(one.table.row.last_call_state).includes("a1 reported no verdict"),
  );
  assertEquals(one.notified, []);

  const two = memoryStore(
    placedBooking(
      { call_attempts: 2, next_attempt_at: "2026-01-01T00:00:00Z" } as Partial<
        OutcomeTicket
      >,
    ),
  );
  await applyCallResult(two.store, "conv_1", DONE_SUCCESS);
  assertEquals(two.table.row.state, "unresolved");
  assertEquals(two.notified, ["unresolved"]);
  // The spent no-verdict end closes like the spent unknown end (MESITA-5858):
  // the last try was not read either way, and no try is left parked.
  const unknown = memoryStore(
    placedBooking(
      { call_attempts: 2, next_attempt_at: "2026-01-01T00:00:00Z" } as Partial<
        OutcomeTicket
      >,
    ),
  );
  await applyCallResult(unknown.store, "conv_1", GIVE_UP);
  for (const end of [two.table.row, unknown.table.row]) {
    assertEquals(end.attempts_state, "exhausted");
    assertEquals(end.next_attempt_at, null);
  }
});

// A stuck hold is data loss (MESITA-5622): the place keeps a table nobody
// will sit at. The sweep rings the release notice a pending notice owes.
Deno.test("a change whose last call ends with no verdict owes the place the old table's release, once", async () => {
  const moving = () =>
    placedBooking({ call_attempts: 2, modification_of: "t0" });
  const { store, table, notified } = memoryStore(moving());
  // The webhook and the cron's read of the same call arrive together.
  const both = await Promise.all([
    applyCallResult(store, "conv_1", DONE_SUCCESS),
    applyCallResult(store, "conv_1", DONE_SUCCESS),
  ]);
  assertEquals(both.filter((r) => r.applied).length, 1);
  assertEquals(table.row.state, "unresolved");
  assertEquals(table.row.notice_kind, "place_cancel");
  assertEquals(table.row.notice_state, "pending");
  assertEquals(table.row.notice_attempts, 0);
  assertEquals(notified, ["unresolved"]);

  // With a try left nothing is released: the change may still be made.
  const early = memoryStore(placedBooking({ modification_of: "t0" }));
  await applyCallResult(early.store, "conv_1", DONE_SUCCESS);
  assertEquals(early.table.row.attempts_state, "scheduled");
  assertEquals(early.table.row.notice_state, "none");

  // A new booking holds no old table.
  const fresh = memoryStore(placedBooking({ call_attempts: 2 }));
  await applyCallResult(fresh.store, "conv_1", DONE_SUCCESS);
  assertEquals(fresh.table.row.notice_state, "none");
});

// The platform flagged voicemail, and the callee's line has words: a person
// (or a greeting) — Mesita cannot tell which.
const VOICEMAIL = readConversation({
  status: "done",
  transcript: [
    {
      role: "user",
      message: "Ha llamado a Lugar. Deje su mensaje después del tono.",
    },
    { role: "agent", tool_calls: [{ tool_name: "voicemail_detection" }] },
  ],
  analysis: { call_successful: "failure" },
  metadata: { call_duration_secs: 12 },
});
// The platform flagged voicemail and the callee has no turn with text.
const SILENT_VOICEMAIL = readConversation({
  status: "done",
  transcript: [
    { role: "user", message: "" },
    { role: "agent", tool_calls: [{ tool_name: "voicemail_detection" }] },
  ],
  metadata: { call_duration_secs: 9 },
});
// An IVR that played hold music, or a pickup with nobody there.
const NOBODY_SPOKE = readConversation({
  status: "done",
  transcript: [{ role: "agent", message: "Hola, buenas tardes" }],
  metadata: { termination_reason: "Client disconnected" },
});

Deno.test("voicemail is the platform's own tool call, never words that hold its name (MESITA-5858)", () => {
  // A callee (or the agent) who says the characters is not a voicemail.
  const said = readConversation({
    status: "done",
    transcript: [
      { role: "agent", message: "Hola, llamo para una reservación" },
      {
        role: "user",
        message: "¿voicemail_detection? Sí, tenemos mesa a las ocho.",
      },
      {
        role: "agent",
        message: "voicemail_detection",
        tool_results: [{ tool_name: "end_call" }],
      },
    ],
  });
  assertEquals(said.voicemail, false);
  assertEquals(said.machine, false);
  assertEquals(VOICEMAIL.voicemail, true);
  assertEquals(SILENT_VOICEMAIL.voicemail, true);
  // The termination reason still counts, as before.
  assertEquals(
    readConversation({
      status: "done",
      metadata: { termination_reason: "Voicemail detected" },
    }).voicemail,
    true,
  );
});

// A second booking at the same place is an unwanted write: a call where the
// callee spoke keeps the "already noted?" opening even under a voicemail flag.
Deno.test("voicemail flagged over a callee who spoke, no verdict: one try used, the next call asks whether the table is already noted (MESITA-5858)", async () => {
  assert(VOICEMAIL.answered && VOICEMAIL.voicemail && !VOICEMAIL.machine);
  const { store, table, notified } = memoryStore(placedBooking());
  // The webhook and the cron's read land together: one write.
  const both = await Promise.all([
    applyCallResult(store, "conv_1", VOICEMAIL),
    applyCallResult(store, "conv_1", VOICEMAIL),
  ]);
  assertEquals(both.filter((r) => r.applied).length, 1);
  const row = table.row;
  assertEquals(row.state, "pending");
  assertEquals(row.attempts_state, "scheduled");
  const log = row.attempts as Array<{ result: string }>;
  assertEquals(log.length, 1);
  assertEquals(log[0].result, "no_verdict");
  assert(hadUnreadCall(log));
  assertEquals(notified, []);
});

Deno.test("a pickup with no callee turn and no verdict from a1 is no answer, retried by the no-answer rule (MESITA-5622)", async () => {
  for (const machine of [SILENT_VOICEMAIL, NOBODY_SPOKE]) {
    assert(machine.answered && machine.machine);
    const one = memoryStore(placedBooking());
    await applyCallResult(one.store, "conv_1", machine);
    const row = one.table.row;
    assertEquals(row.state, "pending");
    assertEquals(row.attempts_state, "scheduled");
    assert(
      typeof row.next_attempt_at === "string" &&
        Date.parse(row.next_attempt_at) > Date.now(),
    );
    const log = row.attempts as Array<
      { result: string; outcome?: string | null }
    >;
    assertEquals(log[0].result, "no_answer");
    assert(String(log[0].outcome).includes("no answer"));
    assert(!String(row.last_call_state).includes("answered"));
    // Nobody could have said yes: the next call does not ask "already noted?".
    assertEquals(hadUnreadCall(log), false);

    // On the last try it ends as every unanswered booking does, and a change
    // frees the old table.
    const last = memoryStore(
      placedBooking({ call_attempts: 2, modification_of: "t0" }),
    );
    await applyCallResult(last.store, "conv_1", machine);
    assertEquals(last.table.row.state, "unreachable");
    assertEquals(last.table.row.attempts_state, "exhausted");
    assertEquals(last.table.row.notice_state, "pending");
    assertEquals(last.notified, ["unreachable"]);
  }
  // A voicemail reason with no transcript says nothing about who spoke: the
  // call stays unread and keeps the question.
  const byReason = readConversation({
    status: "done",
    metadata: { termination_reason: "Voicemail detected" },
  });
  assertEquals(byReason.machine, false);
});

Deno.test("a person who answered, or a call with no transcript, still reads no_verdict; a1's verdict outranks a machine", async () => {
  assertEquals(DONE_SUCCESS.machine, false);
  // No transcript says nothing about who spoke.
  const bare = readConversation({ status: "done" });
  assertEquals(bare.machine, false);
  const { store, table } = memoryStore(placedBooking());
  await applyCallResult(store, "conv_1", bare);
  assertEquals(
    (table.row.attempts as Array<{ result: string }>)[0].result,
    "no_verdict",
  );

  // a1 reported the yes before the line went to a machine.
  const yes = memoryStore(placedBooking({ reported_verdict: "confirmed" }));
  await applyCallResult(yes.store, "conv_1", VOICEMAIL);
  assertEquals(yes.table.row.state, "confirmed");

  // The guest callback is not told by a voicemail: it climbs the no-answer
  // ladder (MESITA-6192).
  const guest = memoryStore(placedBooking({
    state: "confirmed",
    attempts_state: "answered",
    last_conversation_id: null,
    callback_state: "ringing",
    callback_conversation_id: "conv_1",
  }));
  await applyCallResult(guest.store, "conv_1", VOICEMAIL);
  assertEquals(guest.table.row.callback_state, "scheduled");
});

// A phone menu that talks (MESITA-5859): the callee has turns and no voicemail
// flag, so only a1's own `machine` report says nobody came on.
const TALKING_MENU = readConversation({
  status: "done",
  transcript: [
    {
      role: "user",
      message: "Gracias por llamar a Lugar. Para reservaciones, marque 1.",
    },
    { role: "agent", tool_calls: [{ tool_name: "a1_report_outcome" }] },
    { role: "user", message: "Ninguna opción seleccionada. Hasta luego." },
  ],
  analysis: { call_successful: "failure" },
  metadata: { call_duration_secs: 40 },
});

Deno.test("a1 reporting machine on a talking menu is no answer, retried by the no-answer rule (MESITA-5859)", async () => {
  assert(TALKING_MENU.answered && !TALKING_MENU.machine);
  const { store, table, notified } = memoryStore(
    placedBooking({ reported_verdict: "machine" }),
  );
  // The webhook and the cron's read of the same call arrive together.
  const both = await Promise.all([
    applyCallResult(store, "conv_1", TALKING_MENU),
    applyCallResult(store, "conv_1", TALKING_MENU),
  ]);
  assertEquals(both.filter((r) => r.applied).length, 1);
  const row = table.row;
  assertEquals(row.state, "pending");
  assertEquals(row.attempts_state, "scheduled");
  assertEquals(row.call_attempts, 1);
  assertEquals(row.reported_verdict, null);
  assert(
    typeof row.next_attempt_at === "string" &&
      Date.parse(row.next_attempt_at) > Date.now(),
  );
  const log = row.attempts as Array<
    { result: string; outcome?: string | null }
  >;
  assertEquals(log.length, 1);
  assertEquals(log[0].result, "no_answer");
  assert(
    String(row.last_call_state).includes("no answer (phone menu or recording)"),
  );
  assert(!String(row.last_call_state).includes("answered"));
  // Nobody could have said yes: the next call opens plainly.
  assertEquals(hadUnreadCall(log), false);
  assertEquals(notified, []);

  // The same report on a call whose end was never read is still no answer.
  const unread = memoryStore(placedBooking({ reported_verdict: "machine" }));
  await applyCallResult(
    unread.store,
    "conv_1",
    giveUp("status initiated never final"),
  );
  assertEquals(
    (unread.table.row.attempts as Array<{ result: string }>)[0].result,
    "no_answer",
  );
  assertEquals(unread.table.row.attempts_state, "scheduled");
});

// A stuck hold is data loss: the place keeps a table nobody will sit at.
Deno.test("a change whose last try a1 reports as machine frees the original table, once (MESITA-5859)", async () => {
  const { store, table, notified } = memoryStore(
    placedBooking({
      call_attempts: 2,
      modification_of: "t0",
      reported_verdict: "machine",
    }),
  );
  const both = await Promise.all([
    applyCallResult(store, "conv_1", TALKING_MENU),
    applyCallResult(store, "conv_1", TALKING_MENU),
  ]);
  assertEquals(both.filter((r) => r.applied).length, 1);
  assertEquals(table.row.state, "unreachable");
  assertEquals(table.row.attempts_state, "exhausted");
  assertEquals(table.row.notice_kind, "place_cancel");
  assertEquals(table.row.notice_state, "pending");
  assertEquals(table.row.notice_attempts, 0);
  assertEquals(
    (table.row.attempts as Array<{ result: string }>)[0].result,
    "no_answer",
  );
  assertEquals(notified, ["unreachable"]);
});

// A stuck hold is data loss: a wrong line ends the change on its first call.
Deno.test("a change that reaches a wrong number frees the original table, once (MESITA-5924)", async () => {
  const { store, table, notified } = memoryStore(
    placedBooking({ modification_of: "t0", reported_verdict: "wrong_number" }),
  );
  const both = await Promise.all([
    applyCallResult(store, "conv_1", DONE_SUCCESS),
    applyCallResult(store, "conv_1", DONE_SUCCESS),
  ]);
  assertEquals(both.filter((r) => r.applied).length, 1);
  assertEquals(table.row.state, "unresolved");
  assertEquals(table.row.attempts_state, "exhausted");
  assertEquals(table.row.notice_kind, "place_cancel");
  assertEquals(table.row.notice_state, "pending");
  assertEquals(table.row.notice_attempts, 0);
  assertEquals(
    (table.row.attempts as Array<{ result: string }>)[0].result,
    "wrong_number",
  );
  assertEquals(notified, ["unresolved"]);

  // A new booking at a wrong number holds no old table.
  const fresh = memoryStore(
    placedBooking({ reported_verdict: "wrong_number" }),
  );
  await applyCallResult(fresh.store, "conv_1", DONE_SUCCESS);
  assertEquals(fresh.table.row.state, "unresolved");
  assertEquals(fresh.table.row.notice_state, "none");
});

Deno.test("a person who answered with nothing reported still reads no_verdict; a person's verdict outranks a menu", async () => {
  // Callee turns, no report from a1: answered, no verdict (MESITA-5561).
  const { store, table } = memoryStore(placedBooking());
  await applyCallResult(store, "conv_1", TALKING_MENU);
  assertEquals(
    (table.row.attempts as Array<{ result: string }>)[0].result,
    "no_verdict",
  );

  // a1 got through the menu to a person, who said yes.
  const yes = memoryStore(placedBooking({ reported_verdict: "confirmed" }));
  await applyCallResult(yes.store, "conv_1", TALKING_MENU);
  assertEquals(yes.table.row.state, "confirmed");
});

Deno.test("unread: the give-up racing a late webhook schedules exactly one next attempt", async () => {
  const { store, table, notified } = memoryStore(placedBooking());
  const both = await Promise.all([
    applyCallResult(store, "conv_1", giveUp("status initiated never final")),
    applyCallResult(store, "conv_1", INITIATION_FAILURE),
  ]);
  assertEquals(both.filter((r) => r.applied).length, 1);
  assertEquals(table.row.attempts_state, "scheduled");
  assertEquals(table.row.state, "pending");
  assertEquals(notified, []);
  // The first call's result arriving after the retry was scheduled changes nothing.
  const lateYes = await applyCallResult(store, "conv_1", DONE_SUCCESS);
  assertEquals(lateYes, { applied: false, reason: "not_awaiting" });
});

Deno.test("unread: the call after an unread one asks first whether the table is already noted", () => {
  const vars = {
    placeName: "Lugar",
    guestName: "Ana Ruiz",
    referenceCode: "12345678",
    partySize: 2,
    dateEs: "sábado 2 de agosto",
    timeEs: "8:30 p.m.",
    specialRequests: "",
    runId: "run-b",
    placeNotes: "Reservan por teléfono.",
  };
  assertEquals(
    hadUnreadCall([{ result: "no_answer" }, {
      result: "placement failed: 400",
    }]),
    false,
  );
  assertEquals(hadUnreadCall([{ result: "unknown" }]), true);
  assertEquals(hadUnreadCall([{ result: "no_verdict" }]), true);
  // Unread, then read (MESITA-5619): the place has answered since, so the
  // next call does not carry the note.
  assertEquals(
    hadUnreadCall([{ result: "unknown" }, { result: "counter_offer" }, {
      result: "dialing",
    }]),
    false,
  );
  assertEquals(
    hadUnreadCall([{ result: "no_verdict" }, { result: "counter_offer" }]),
    false,
  );
  // Unread, then a call that never rang: the doubt stands.
  assertEquals(
    hadUnreadCall([{ result: "unknown" }, { result: "placement failed: 400" }]),
    true,
  );
  // Nor does a call nobody picked up, one the platform killed, or one that
  // reached no one who books: the place still has not answered.
  assertEquals(
    hadUnreadCall([{ result: "unknown" }, { result: "no_answer" }]),
    true,
  );
  assertEquals(
    hadUnreadCall([{ result: "no_verdict" }, { result: "platform_killed" }]),
    true,
  );
  assertEquals(
    hadUnreadCall([{ result: "unknown" }, { result: "unreachable" }]),
    true,
  );
  // Read, then unread again: it asks again.
  assertEquals(
    hadUnreadCall([{ result: "unknown" }, { result: "counter_offer" }, {
      result: "no_verdict",
    }]),
    true,
  );
  // A call that moves a table asks about the new terms, and is told not to
  // move it twice.
  const move = unreadCallNote({
    ...vars,
    modificationOf: { dateEs: "sábado 2 de agosto", timeEs: "7:00 p.m." },
  });
  assert(
    move.includes(
      "pregunta si ya tienen anotada una reservación a nombre de Ana Ruiz para el sábado 2 de agosto a las 8:30 p.m.",
    ),
  );
  assert(move.includes("no pidas moverla ni pidas otra mesa"));
  assert(move.endsWith("Reservan por teléfono."));
  const note = unreadCallNote(vars);
  assert(
    note.includes(
      "Antes de pedir mesa, pregunta si ya tienen anotada una reservación a nombre de Ana Ruiz",
    ),
  );
  assert(note.includes("sábado 2 de agosto a las 8:30 p.m."));
  assert(note.includes("no pidas otra"));
  assert(note.endsWith("Reservan por teléfono."));
});

Deno.test("unread: a verdict a1 reported outranks the give-up", async () => {
  const said = memoryStore(placedBooking({ reported_verdict: "confirmed" }));
  await applyCallResult(said.store, "conv_1", GIVE_UP);
  assertEquals(said.table.row.state, "confirmed");
  assertEquals(said.table.row.reported_verdict, "confirmed");
});

Deno.test("no redial: the cron reads a fresh owed call and gives up only after 30 min", () => {
  const now = Date.now();
  // Read from the first sweep after the call is placed, not after 10 min.
  assertEquals(owedCallStep(new Date(now - 20_000).toISOString(), now), "read");
  assertEquals(
    owedCallStep(new Date(now - 12 * 60_000).toISOString(), now),
    "read",
  );
  assertEquals(
    owedCallStep(new Date(now - 31 * 60_000).toISOString(), now),
    "read_or_give_up",
  );
});

// ── Calling ends with the call; no pending ticket waits forever (MESITA-5564) ─

Deno.test("no way out: a pending ticket with a running attempt always gets a sweep step", () => {
  const now = Date.now();
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  const running = (over: Partial<OutcomeTicket>) =>
    inFlightStep("book", placedBooking(over), now);

  // Never placed: reaped once its claim is stale, and at once with no claim
  // time; only a fresh claim waits, because its worker is still dialing.
  assertEquals(
    running({ last_conversation_id: null, claimed_at: ago(1) }),
    "dialing",
  );
  assertEquals(
    running({ last_conversation_id: null, claimed_at: ago(11) }),
    "reap",
  );
  assertEquals(
    running({ last_conversation_id: null, claimed_at: null }),
    "reap",
  );

  // Placed: read from the first sweep; given up 30 min after the claim.
  assertEquals(running({ claimed_at: ago(0.5) }), "read");
  assertEquals(running({ claimed_at: ago(31) }), "read_or_give_up");

  // Placed with no claim time: the clock is the call's own log row; with no
  // row either, it is read once and given up at that read.
  const row = (
    min: number,
  ) => [{
    n: 1,
    started_at: ago(min),
    conversation_id: "conv_1",
    result: "ringing",
  }];
  assertEquals(running({ claimed_at: null, attempts: row(2) }), "read");
  assertEquals(
    running({ claimed_at: null, attempts: row(31) }),
    "read_or_give_up",
  );
  assertEquals(running({ claimed_at: null, attempts: [] }), "read_or_give_up");

  // Every shape above is a step, never "nothing": no running attempt is left
  // without a way out. A leg that is not in flight is not the sweep's.
  assertEquals(
    inFlightStep("book", placedBooking({ attempts_state: "scheduled" }), now),
    null,
  );
});

Deno.test("no way out: a placed call with no claim time and no readable result is given up, not left running", async () => {
  const stuck = memoryStore(placedBooking({ claimed_at: null, attempts: [] }));
  assertEquals(
    inFlightStep(
      "book",
      stuck.table.row as unknown as OutcomeTicket,
      Date.now(),
    ),
    "read_or_give_up",
  );
  const res = await applyCallResult(
    stuck.store,
    "conv_1",
    giveUp("status initiated never final"),
  );
  assertEquals(res.applied && res.state, "scheduled");
  assertEquals(stuck.table.row.attempts_state, "scheduled");
  assertEquals(
    inFlightStep(
      "book",
      stuck.table.row as unknown as OutcomeTicket,
      Date.now(),
    ),
    null,
  );
});

Deno.test("claim: every finished call releases the claim, on every leg", async () => {
  const yes = memoryStore(
    placedBooking({ reported_verdict: "confirmed", consumer_notify: "app" }),
  );
  await applyCallResult(yes.store, "conv_1", DONE_SUCCESS);
  assertEquals(yes.table.row.state, "confirmed");
  assertEquals(yes.table.row.claimed_at, null);

  const no = memoryStore(
    placedBooking({ reported_verdict: "declined", consumer_notify: "app" }),
  );
  await applyCallResult(no.store, "conv_1", DONE_SUCCESS);
  assertEquals(no.table.row.state, "declined");
  assertEquals(no.table.row.claimed_at, null);

  const silent = memoryStore(placedBooking());
  await applyCallResult(silent.store, "conv_1", INITIATION_FAILURE);
  assertEquals(silent.table.row.attempts_state, "scheduled");
  assertEquals(silent.table.row.claimed_at, null);

  const guest = memoryStore(placedBooking({
    state: "confirmed",
    attempts_state: "answered",
    callback_state: "ringing",
    callback_conversation_id: "conv_g",
  }));
  await applyCallResult(guest.store, "conv_g", DONE_SUCCESS);
  assertEquals(guest.table.row.claimed_at, null);

  const notice = memoryStore(placedBooking({
    state: "cancelled",
    attempts_state: "cancelled",
    notice_kind: "place_cancel",
    notice_state: "running",
    notice_conversation_id: "conv_n",
  }));
  await applyCallResult(notice.store, "conv_n", DONE_SUCCESS);
  assertEquals(notice.table.row.notice_state, "done");
  assertEquals(notice.table.row.claimed_at, null);
});

Deno.test("claim: a finished call leaves the claim of another call still dialing or on the line", async () => {
  const claimedAt = new Date(Date.now() - 60_000).toISOString();
  const both = memoryStore(placedBooking({
    state: "cancelled",
    attempts_state: "cancelled",
    claimed_at: claimedAt,
    notice_kind: "place_cancel",
    notice_state: "running",
    notice_conversation_id: "conv_n",
    reminder_state: "calling",
  }));
  await applyCallResult(both.store, "conv_n", DONE_SUCCESS);
  assertEquals(both.table.row.notice_state, "done");
  assertEquals(both.table.row.claimed_at, claimedAt);
});

// MESITA-5922: an unread booking call (unknown end, or answered with no
// verdict) released the claim itself, so a notice still on the line lost its
// clock and the reaper set it back to due now (a second notice call).
Deno.test("claim: an unread booking call keeps the claim of a notice still on the line, and releases it when none is", async () => {
  const claimedAt = new Date(Date.now() - 60_000).toISOString();
  const noticeRunning = {
    claimed_at: claimedAt,
    notice_kind: "change_declined",
    notice_state: "running",
    notice_conversation_id: "conv_n",
  };
  for (const result of [GIVE_UP, DONE_SUCCESS]) {
    const busy = memoryStore(placedBooking(noticeRunning));
    await applyCallResult(busy.store, "conv_1", result);
    assertEquals(busy.table.row.attempts_state, "scheduled");
    assertEquals(busy.table.row.notice_state, "running");
    assertEquals(busy.table.row.claimed_at, claimedAt);

    const alone = memoryStore(placedBooking({ claimed_at: claimedAt }));
    await applyCallResult(alone.store, "conv_1", result);
    assertEquals(alone.table.row.attempts_state, "scheduled");
    assertEquals(alone.table.row.claimed_at, null);
  }
});

// ── Reading a conversation ─────────────────────────────────────────────────

Deno.test("readConversation: failed with nobody speaking is no answer; live is not final", () => {
  const failed = readConversation({
    status: "failed",
    transcript: [{ role: "agent", message: "Hola" }],
  });
  assert(failed.final && !failed.answered);
  const live = readConversation({ status: "in-progress" });
  assert(!live.final);
  const killed = readConversation({
    status: "failed",
    metadata: { error: { code: 1002 } },
  });
  assertEquals(killed.errorCode, 1002);
});

// ── "If we can't book you: App + call me" (MESITA-4188) ─────────────────────
// Mexico City: 18:00Z is 12:00 local (callable); 06:00Z is 00:00 (quiet).
const NOON_MX = new Date("2026-11-17T18:00:00Z");
const MIDNIGHT_MX = new Date("2026-11-17T06:00:00Z");
const TONIGHT_8PM = "2026-11-18T02:00:00.000Z";

Deno.test("not booked: a flat no rings a guest who asked, now, inside the window", async () => {
  const { store, table, notified, kicked } = memoryStore(
    placedBooking({
      reported_verdict: "declined",
      consumer_notify: "call",
      reserved_at: TONIGHT_8PM,
    }),
  );
  await applyCallResult(store, "conv_1", DONE_SUCCESS, NOON_MX);
  assertEquals(table.row.state, "declined");
  assertEquals(table.row.callback_state, "scheduled");
  assertEquals(table.row.callback_next_attempt_at, NOON_MX.toISOString());
  assertEquals(notified, ["declined"]); // the app hears it too
  assertEquals(kicked, ["t1"]);
});

Deno.test("not booked: an app-only guest gets no call", async () => {
  const { store, table, kicked } = memoryStore(
    placedBooking({
      reported_verdict: "declined",
      consumer_notify: "app",
      reserved_at: TONIGHT_8PM,
    }),
  );
  await applyCallResult(store, "conv_1", DONE_SUCCESS, NOON_MX);
  assertEquals(table.row.callback_state, "skipped");
  assertEquals(kicked, []);
});

Deno.test("not booked: past 22:00 the call waits for 09:00 and is not kicked", async () => {
  const { store, table, kicked } = memoryStore(
    placedBooking({
      reported_verdict: "declined",
      consumer_notify: "call",
      reserved_at: TONIGHT_8PM,
    }),
  );
  await applyCallResult(store, "conv_1", DONE_SUCCESS, MIDNIGHT_MX);
  assertEquals(table.row.callback_state, "scheduled");
  assertEquals(table.row.callback_next_attempt_at, "2026-11-17T15:00:00.000Z"); // 09:00 MX
  assertEquals(kicked, []);
});

Deno.test("not booked: nobody who books answered, last try — the guest who asked is rung", async () => {
  const { store, table, kicked } = memoryStore(
    placedBooking({
      reported_verdict: "unreachable",
      consumer_notify: "call",
      reserved_at: TONIGHT_8PM,
      call_attempts: 2,
      attempts_planned: 2,
    }),
  );
  await applyCallResult(store, "conv_1", DONE_SUCCESS, NOON_MX);
  assertEquals(table.row.state, "unreachable");
  assertEquals(table.row.callback_state, "scheduled");
  assertEquals(kicked, ["t1"]);
});

// ── One log row per call, on every leg (MESITA-5562) ───────────────────────

type LogRow = {
  n: number;
  conversation_id: string | null;
  result: string;
  ended_at?: string | null;
  duration_secs?: number | null;
  outcome?: string | null;
  summary?: string | null;
};

Deno.test("log: a booking call's row keeps how it ended, and the next call does not rewrite it", async () => {
  const { store, table } = memoryStore(placedBooking());
  await applyCallResult(
    store,
    "conv_1",
    giveUp("status in-progress never final"),
  );
  const [row] = table.row.attempts as LogRow[];
  assertEquals(row.result, "unknown");
  assert(row.ended_at);
  assert(
    row.outcome?.includes("outcome unknown (status in-progress never final)"),
    row.outcome ?? "",
  );
  const closed = structuredClone(row);

  // Intent 2 rings and the place confirms: row 1 is untouched.
  const attempts = [...(table.row.attempts as LogRow[]), {
    n: 2,
    started_at: new Date().toISOString(),
    conversation_id: "conv_2",
    result: "ringing",
  }];
  Object.assign(table.row, {
    attempts,
    call_attempts: 2,
    attempts_state: "running",
    last_conversation_id: "conv_2",
    reported_verdict: "confirmed",
  });
  await applyCallResult(
    store,
    "conv_2",
    readConversation({
      status: "done",
      transcript: [{ role: "user", message: "Sí" }],
      metadata: { call_duration_secs: 70, start_time_unix_secs: 1_800_000_000 },
      analysis: {
        call_successful: "success",
        transcript_summary: "The place confirmed the table.",
      },
    }),
  );
  const rows = table.row.attempts as LogRow[];
  assertEquals(rows[0], closed);
  assertEquals(rows[1].result, "confirmed");
  assertEquals(rows[1].duration_secs, 70);
  assertEquals(rows[1].summary, "The place confirmed the table.");
  assertEquals(
    rows[1].ended_at,
    new Date((1_800_000_000 + 70) * 1000).toISOString(),
  );
  assert(rows[1].outcome?.startsWith("intent 2: place confirmed"));
});

Deno.test("log: the guest call, the notice and the reminder each write a row on their own leg only", async () => {
  const guest = memoryStore(placedBooking({
    state: "confirmed",
    attempts_state: "answered",
    callback_state: "ringing",
    callback_conversation_id: "conv_g",
    callback_log: [{
      n: 1,
      started_at: new Date().toISOString(),
      conversation_id: "conv_g",
      result: "ringing",
    }],
  }));
  const bookingLog = structuredClone(guest.table.row.attempts);
  await applyCallResult(guest.store, "conv_g", INITIATION_FAILURE);
  const [g] = guest.table.row.callback_log as LogRow[];
  assertEquals(g.result, "no_answer");
  assert(g.outcome?.includes("guest didn't answer"));
  assertEquals(guest.table.row.attempts, bookingLog);

  // A second delivery of the same event adds no row.
  await applyCallResult(guest.store, "conv_g", INITIATION_FAILURE);
  assertEquals((guest.table.row.callback_log as LogRow[]).length, 1);

  const notice = memoryStore(placedBooking({
    state: "cancelled",
    attempts_state: "answered",
    notice_kind: "place_cancel",
    notice_state: "running",
    notice_conversation_id: "conv_n",
  }));
  await applyCallResult(notice.store, "conv_n", DONE_SUCCESS);
  const [n] = notice.table.row.notice_log as LogRow[];
  assertEquals([n.conversation_id, n.result, n.outcome], [
    "conv_n",
    "answered",
    "cancel notice (place) delivered",
  ]);
  assertEquals(n.duration_secs, 70);

  const reminder = memoryStore(placedBooking({
    state: "confirmed",
    attempts_state: "answered",
    reminder_state: "ringing",
    reminder_conversation_id: "conv_r",
  }));
  await applyCallResult(reminder.store, "conv_r", INITIATION_FAILURE);
  const [r] = reminder.table.row.reminder_log as LogRow[];
  assertEquals([r.result, r.outcome], [
    "no_answer",
    "reminder — guest didn't answer; app is the fallback",
  ]);
});

Deno.test("log: a call the platform killed keeps its row, uncharged", async () => {
  const { store, table } = memoryStore(placedBooking());
  await applyCallResult(
    store,
    "conv_1",
    readConversation({ status: "failed", metadata: { error: { code: 1002 } } }),
  );
  assertEquals(table.row.call_attempts, 0);
  const [row] = table.row.attempts as LogRow[];
  assertEquals(row.result, "platform_killed");
  assert(row.outcome?.includes("platform killed the call"));
});

// MESITA-5654: a call whose row is missing used to close as "unknown", which
// reads as "Mesita never learned how it ended".
Deno.test("log: a call closed without its row keeps its real result, and the next call is not opened as after an unread one", async () => {
  const lost = () => memoryStore(placedBooking({ attempts: [] }));

  const noAnswer = lost();
  await applyCallResult(noAnswer.store, "conv_1", INITIATION_FAILURE);
  const [row] = noAnswer.table.row.attempts as LogRow[];
  assertEquals([row.n, row.conversation_id, row.result], [
    1,
    "conv_1",
    "no_answer",
  ]);
  assert(row.ended_at);
  assert(row.outcome?.startsWith("intent 1: no answer"), row.outcome ?? "");
  assertEquals(noAnswer.table.row.attempts_state, "scheduled");
  assertEquals(hadUnreadCall(noAnswer.table.row.attempts as LogRow[]), false);

  const yes = memoryStore(
    placedBooking({ attempts: [], reported_verdict: "confirmed" }),
  );
  await applyCallResult(yes.store, "conv_1", DONE_SUCCESS);
  assertEquals((yes.table.row.attempts as LogRow[]).map((a) => a.result), [
    "confirmed",
  ]);

  const killed = lost();
  await applyCallResult(
    killed.store,
    "conv_1",
    readConversation({ status: "failed", metadata: { error: { code: 1002 } } }),
  );
  assertEquals((killed.table.row.attempts as LogRow[]).map((a) => a.result), [
    "platform_killed",
  ]);

  // A call that really was not read still says so.
  const unread = lost();
  await applyCallResult(
    unread.store,
    "conv_1",
    giveUp("status in-progress never final"),
  );
  assertEquals((unread.table.row.attempts as LogRow[]).map((a) => a.result), [
    "unknown",
  ]);
  assert(hadUnreadCall(unread.table.row.attempts as LogRow[]));
});

// MESITA-5851: the platform-kill park answers to the give-up line like every
// other park. A late retry used to be written as scheduled and ended by the
// next sweep within a minute.
Deno.test("park: a platform kill whose retry falls past the give-up line ends the reservation at once", async () => {
  const KILLED = readConversation({
    status: "failed",
    metadata: { error: { code: 1002 } },
  });
  // Three tries made, so the line holds; the table is 2 h 5 min away and the
  // lead is 120 min: the outage retry (12–18 min) falls past the line.
  const late = memoryStore(
    placedBooking({
      call_attempts: 3,
      attempts_planned: 6,
      consumer_notify: "app",
      reserved_at: new Date(Date.now() + 125 * 60_000).toISOString(),
    }),
  );
  const res = await applyCallResult(late.store, "conv_1", KILLED);
  assertEquals(res.applied, true);
  assertEquals(late.table.row.state, "unresolved");
  assertEquals(late.table.row.attempts_state, "exhausted");
  assertEquals(late.table.row.next_attempt_at, null);
  // The killed call was not charged.
  assertEquals(late.table.row.call_attempts, 2);
  assertEquals(late.notified, ["unresolved"]);
  assert(
    String(late.table.row.last_call_state).startsWith(
      "intent 3: platform killed the call (code 1002) — the next try",
    ),
    String(late.table.row.last_call_state),
  );
  assertEquals((late.table.row.attempts as LogRow[]).map((a) => a.result), [
    "platform_killed",
  ]);

  // The same kill with the table a day away parks on the outage clock.
  const early = memoryStore(
    placedBooking({ call_attempts: 3, attempts_planned: 6 }),
  );
  await applyCallResult(early.store, "conv_1", KILLED);
  assertEquals(early.table.row.state, "pending");
  assertEquals(early.table.row.attempts_state, "scheduled");
  assertEquals(early.notified, []);
});

// ── A cancel notice nobody heard (MESITA-5890) ─────────────────────────────
// A place told only by a machine may keep the old table: a change whose new
// terms failed owes "drop the old table" (releaseOldHold), and a phone menu or
// a voicemail did not hear it.

function owedNotice(over: Partial<OutcomeTicket> = {}): OutcomeTicket {
  return placedBooking({
    state: "unreachable",
    attempts_state: "exhausted",
    last_conversation_id: null,
    claimed_at: null,
    notice_kind: "place_cancel",
    notice_state: "running",
    notice_attempts: 0,
    notice_conversation_id: "conv_n",
    ...over,
  });
}

// a1 at a talking menu: the callee has turns, and a1 reported `machine` with
// its own tool call (the report itself is ignored on a notice call).
const MENU_ON_NOTICE = readConversation({
  status: "done",
  transcript: [
    {
      role: "user",
      message: "Gracias por llamar a Lugar. Para reservaciones, marque 1.",
    },
    {
      role: "agent",
      tool_calls: [{
        tool_name: "a1_report_outcome",
        params_as_json: JSON.stringify({
          reference_code: "12345678",
          verdict: "machine",
          call_context: "cancellation",
        }),
      }],
    },
  ],
  metadata: { call_duration_secs: 35 },
});

Deno.test("a1's own machine report is read from its tool call, and only for machine", () => {
  assert(MENU_ON_NOTICE.answered && MENU_ON_NOTICE.machineReported);
  assertEquals(MENU_ON_NOTICE.machine, false);
  assertEquals(TALKING_MENU.machineReported, false);
  assertEquals(DONE_SUCCESS.machineReported, false);
  const declined = readConversation({
    status: "done",
    transcript: [{
      role: "agent",
      tool_calls: [{
        tool_name: "a1_report_outcome",
        params_as_json: '{"verdict":"declined"}',
      }],
    }],
  });
  assertEquals(declined.machineReported, false);
  const broken = readConversation({
    status: "done",
    transcript: [{
      role: "agent",
      tool_calls: [{ tool_name: "a1_report_outcome", params_as_json: "{" }],
    }],
  });
  assertEquals(broken.machineReported, false);
});

Deno.test("a place cancel notice answered by a voicemail, a menu or nobody is retried, not done (MESITA-5890)", async () => {
  const cases = [
    [VOICEMAIL, "voicemail answered"],
    [SILENT_VOICEMAIL, "voicemail answered"],
    [MENU_ON_NOTICE, "phone menu or recording"],
    [NOBODY_SPOKE, "nobody spoke"],
  ] as const;
  for (const [r, why] of cases) {
    const { store, table } = memoryStore(owedNotice());
    const out = await applyCallResult(store, "conv_n", r);
    assert(out.applied, why);
    assertEquals(table.row.notice_state, "scheduled", why);
    assertEquals(table.row.notice_attempts, 1, why);
    assert(typeof table.row.notice_next_at === "string", why);
    assert(String(table.row.last_call_state).includes(why), why);
    const [row] = table.row.notice_log as Array<{ result: string }>;
    assertEquals(row.result, r.voicemail ? "voicemail" : "no_answer", why);
  }
  // A person who heard it: delivered, as before.
  const heard = memoryStore(owedNotice());
  await applyCallResult(heard.store, "conv_n", DONE_SUCCESS);
  assertEquals(heard.table.row.notice_state, "done");
});

Deno.test("the last rung: a message on the place's voicemail is delivered, a menu is not (MESITA-5890)", async () => {
  // PLACE_NOTICE_ATTEMPTS is 2: this call is the second and last.
  const lastRung = { notice_attempts: 1 };
  const vm = memoryStore(owedNotice(lastRung));
  await applyCallResult(vm.store, "conv_n", VOICEMAIL);
  assertEquals(vm.table.row.notice_state, "done");
  assertEquals(
    vm.table.row.last_call_state,
    "cancel notice (place) delivered — voicemail only",
  );

  const menu = memoryStore(owedNotice(lastRung));
  await applyCallResult(menu.store, "conv_n", MENU_ON_NOTICE);
  assertEquals(menu.table.row.notice_state, "failed");
  assert(String(menu.table.row.last_call_state).includes("NOT delivered"));
});

// MESITA-5918: the guest took one of the place's offered times; a1 tells the
// place on a confirmed table.
const pickNotice = (over: Partial<OutcomeTicket> = {}) =>
  owedNotice({
    state: "confirmed",
    attempts_state: "answered",
    reported_verdict: "confirmed",
    notice_kind: "offer_taken",
    ...over,
  });

/** A person at the place says the time the guest took is gone; a1 reports
 *  `declined` (the report itself is ignored on a notice call). */
const PICK_GONE = readConversation({
  status: "done",
  transcript: [
    { role: "user", message: "Uy, esa hora ya la dimos, perdón." },
    {
      role: "agent",
      tool_calls: [{
        tool_name: "a1_report_outcome",
        params_as_json: JSON.stringify({
          verdict: "declined",
          call_context: "offer_taken",
        }),
      }],
    },
  ],
  metadata: { call_duration_secs: 30 },
});

Deno.test("a pick's notice a person heard is delivered; the table stays confirmed", async () => {
  const { store, table, notified } = memoryStore(pickNotice());
  await applyCallResult(store, "conv_n", DONE_SUCCESS);
  assertEquals(table.row.notice_state, "done");
  assertEquals(table.row.state, "confirmed");
  assertEquals(
    table.row.last_call_state,
    "offer-taken notice (place) delivered",
  );
  assertEquals(notified, []);
});

Deno.test("a place that no longer has the picked time ends the ticket, tells the guest and calls the one who asked", async () => {
  assert(PICK_GONE.goneReported && !PICK_GONE.machineReported);
  const { store, table, notified, kicked } = memoryStore(
    pickNotice({ consumer_notify: "call" }),
  );
  const out = await applyCallResult(store, "conv_n", PICK_GONE);
  assert(out.applied);
  assertEquals(table.row.state, "unresolved");
  assertEquals(table.row.notice_state, "done");
  assertEquals(table.row.reminder_state, "skipped");
  assertEquals(notified, ["unresolved"]);
  // a2's not-booked call, when inside the guest's hours; held otherwise.
  assertEquals(table.row.callback_state, "scheduled");
  assertEquals(table.row.callback_attempts, 0);
  assertEquals(kicked.length <= 1, true);

  const app = memoryStore(pickNotice({ consumer_notify: "app" }));
  await applyCallResult(app.store, "conv_n", PICK_GONE);
  assertEquals(app.table.row.state, "unresolved");
  assertEquals(app.table.row.callback_state, "skipped");
  assertEquals(app.notified, ["unresolved"]);
  assertEquals(app.kicked, []);

  // The same report on a cancellation notice changes nothing about the
  // ticket: only a pick's notice reads it.
  const release = memoryStore(owedNotice());
  await applyCallResult(release.store, "conv_n", PICK_GONE);
  assertEquals(release.table.row.state, "unreachable");
  assertEquals(release.table.row.notice_state, "done");
  assertEquals(release.notified, []);
});

Deno.test("a pick's notice rides the cancel-notice ladder: voicemail or a menu retries, the last rung's voicemail counts, a menu fails to Needs attention", async () => {
  const vm = memoryStore(pickNotice());
  await applyCallResult(vm.store, "conv_n", VOICEMAIL);
  assertEquals(vm.table.row.notice_state, "scheduled");
  assertEquals(vm.table.row.state, "confirmed");

  const lastVm = memoryStore(pickNotice({ notice_attempts: 1 }));
  await applyCallResult(lastVm.store, "conv_n", VOICEMAIL);
  assertEquals(lastVm.table.row.notice_state, "done");
  assertEquals(
    lastVm.table.row.last_call_state,
    "offer-taken notice (place) delivered — voicemail only",
  );

  const lastMenu = memoryStore(pickNotice({ notice_attempts: 1 }));
  await applyCallResult(lastMenu.store, "conv_n", MENU_ON_NOTICE);
  assertEquals(lastMenu.table.row.notice_state, "failed");
  assertEquals(lastMenu.table.row.state, "confirmed");
  assert(
    String(lastMenu.table.row.last_call_state).startsWith(
      "offer-taken notice (place) NOT delivered",
    ),
  );
});

Deno.test("a guest cancel notice nobody spoke on is retried too; the guest's voicemail keeps its rung (MESITA-5890)", async () => {
  const guest = (over: Partial<OutcomeTicket> = {}) =>
    owedNotice({
      state: "cancelled",
      attempts_state: "cancelled",
      notice_kind: "guest_cancel",
      ...over,
    });
  const silent = memoryStore(guest());
  await applyCallResult(silent.store, "conv_n", NOBODY_SPOKE);
  assertEquals(silent.table.row.notice_state, "scheduled");

  const vm = memoryStore(guest());
  await applyCallResult(vm.store, "conv_n", VOICEMAIL);
  assertEquals(vm.table.row.notice_state, "scheduled");
  assert(
    String(vm.table.row.last_call_state).includes("cancel notice (guest)"),
  );
});

// ── A cancel that lands while a notice about the live table dials ─────────
// MESITA-5925: the cancel cannot re-arm a notice on the line (MESITA-5919),
// so the kept-table call (change_declined) or the pick's call (offer_taken)
// ends on a cancelled ticket. Whatever it earned, the side that did not
// cancel is owed the cancel: one more call, rung by the retry cron.

/** The kept-table notice on the line, then the guest's cancel landed (the
 *  cancel's own patch: state, cancelled_by, run_id rotated). */
function keptTableCancelled(over: Partial<OutcomeTicket> = {}): OutcomeTicket {
  return owedNotice({
    state: "cancelled",
    attempts_state: "cancelled",
    cancelled_by: "consumer",
    run_id: "run-cancel",
    notice_kind: "change_declined",
    notice_attempts: 0,
    notice_log: [{
      n: 1,
      started_at: new Date().toISOString(),
      conversation_id: "conv_n",
      result: "ringing",
    }],
    ...over,
  });
}

Deno.test("a guest cancel landing while the kept-table notice dials leaves the place told about the cancel, in one more call (MESITA-5925)", async () => {
  const m = memoryStore(keptTableCancelled());
  const res = await applyCallResult(m.store, "conv_n", DONE_SUCCESS);
  assertEquals(res.applied, true);
  assertEquals(m.table.row.state, "cancelled");
  assertEquals(m.table.row.notice_kind, "place_cancel");
  assertEquals(m.table.row.notice_state, "pending");
  assertEquals(m.table.row.notice_attempts, 0);
  assertEquals(m.table.row.notice_next_at, null);
  assertEquals(m.table.row.claimed_at, null);
  // The kept-table call's own row is closed, as heard.
  const log = m.table.row.notice_log as { result: string }[];
  assertEquals(log.length, 1);
  assertEquals(log[0].result, "answered");
  // The retry cron wakes it, and the engine's gate rings it: one more call.
  assertEquals(noticeGate("cancelled", String(m.table.row.notice_kind)), {
    ring: true,
  });
  // A second delivery of the same call changes nothing.
  const snapshot = structuredClone(m.table.row);
  assertEquals(await applyCallResult(m.store, "conv_n", DONE_SUCCESS), {
    applied: false,
    reason: "not_awaiting",
  });
  assertEquals(m.table.row, snapshot);
});

Deno.test("the place is owed the cancel whatever the kept-table call earned: no answer, voicemail, a menu, a platform kill, its last rung (MESITA-5925)", async () => {
  const killed = readConversation({
    status: "failed",
    metadata: { error: { code: 1002 } },
  });
  const cases: [ReturnType<typeof readConversation>, Partial<OutcomeTicket>][] =
    [
      [NOBODY_SPOKE, {}],
      [VOICEMAIL, {}],
      [MENU_ON_NOTICE, {}],
      [killed, {}],
      [NOBODY_SPOKE, { notice_attempts: 5 }],
      [killed, { outage_retries: OUTAGE_MAX_RETRIES }],
    ];
  for (const [r, over] of cases) {
    const m = memoryStore(keptTableCancelled(over));
    await applyCallResult(m.store, "conv_n", r);
    assertEquals(m.table.row.notice_kind, "place_cancel");
    assertEquals(m.table.row.notice_state, "pending");
    assertEquals(m.table.row.notice_attempts, 0);
    assert(String(m.table.row.last_call_state).includes("not delivered"));
  }
});

Deno.test("a place's cancel during the kept-table call owes the guest; a cancel during the pick's call owes the place (MESITA-5925)", async () => {
  const byPlace = memoryStore(keptTableCancelled({ cancelled_by: "business" }));
  await applyCallResult(byPlace.store, "conv_n", DONE_SUCCESS);
  assertEquals(byPlace.table.row.notice_kind, "guest_cancel");
  assertEquals(byPlace.table.row.notice_state, "pending");

  const pick = memoryStore(keptTableCancelled({ notice_kind: "offer_taken" }));
  await applyCallResult(pick.store, "conv_n", DONE_SUCCESS);
  assertEquals(pick.table.row.notice_kind, "place_cancel");
  assertEquals(pick.table.row.notice_state, "pending");
  assertEquals(pick.table.row.state, "cancelled");
});

Deno.test("the kept-table call on a table still confirmed closes as before (MESITA-5925)", async () => {
  const m = memoryStore(keptTableCancelled({
    state: "confirmed",
    attempts_state: "answered",
    cancelled_by: null,
  }));
  await applyCallResult(m.store, "conv_n", DONE_SUCCESS);
  assertEquals(m.table.row.notice_kind, "change_declined");
  assertEquals(m.table.row.notice_state, "done");
});

Deno.test("a cancel landing between the outcome's read and its write: the write loses, the next read owes the place the cancel (MESITA-5925)", async () => {
  // The kept-table call ends while the table is still confirmed; the guest's
  // cancel lands after the outcome read the row and before it wrote. Even
  // with the run_id unchanged, the state guard holds.
  const m = memoryStore(keptTableCancelled({
    state: "confirmed",
    attempts_state: "answered",
    cancelled_by: null,
    run_id: "run-a",
  }));
  const read = m.store.findByConversation;
  let raced = false;
  m.store.findByConversation = async (id) => {
    const t = await read(id);
    if (!raced) {
      raced = true;
      m.table.row = {
        ...m.table.row,
        state: "cancelled",
        attempts_state: "cancelled",
        cancelled_by: "consumer",
      };
    }
    return t;
  };
  const first = await applyCallResult(m.store, "conv_n", DONE_SUCCESS);
  assertEquals(first, { applied: false, reason: "lost_race" });
  assertEquals(m.table.row.notice_state, "running");
  assertEquals(m.table.row.notice_kind, "change_declined");
  // The webhook racing the cron, or the cron's next sweep, reads it again.
  const second = await applyCallResult(m.store, "conv_n", DONE_SUCCESS);
  assertEquals(second.applied, true);
  assertEquals(m.table.row.notice_kind, "place_cancel");
  assertEquals(m.table.row.notice_state, "pending");
  assertEquals(m.table.row.notice_attempts, 0);
});

// ── An owed cancel starts with a full outage budget (MESITA-5945) ──────────
// outage_retries is the ticket's one count. The kept-table call that spent it
// is over once the cancel is owed: the cancel notice must survive its own
// first platform failure instead of going straight to failed.

Deno.test("an armed cancel notice starts with a full outage budget and survives its first platform kill (MESITA-5945)", async () => {
  const killed = readConversation({ status: "failed", metadata: { error: { code: 1002 } } });
  const m = memoryStore(keptTableCancelled({ outage_retries: OUTAGE_MAX_RETRIES }));
  await applyCallResult(m.store, "conv_n", killed);
  assertEquals(m.table.row.notice_kind, "place_cancel");
  assertEquals(m.table.row.notice_state, "pending");
  assertEquals(m.table.row.outage_retries, 0);
  // The engine rings it; the platform kills that call too.
  m.table.row = {
    ...m.table.row,
    notice_state: "running",
    notice_conversation_id: "conv_c",
    notice_log: [{ n: 1, started_at: new Date().toISOString(), conversation_id: "conv_c", result: "ringing" }],
  };
  await applyCallResult(m.store, "conv_c", killed);
  assertEquals(m.table.row.notice_state, "scheduled");
  assertEquals(m.table.row.outage_retries, 1);
});

Deno.test("a move that ends on a spent outage budget still owes the release with a full one (MESITA-5945)", async () => {
  const m = memoryStore(
    placedBooking({ modification_of: "t0", reported_verdict: "wrong_number", outage_retries: OUTAGE_MAX_RETRIES }),
  );
  await applyCallResult(m.store, "conv_1", DONE_SUCCESS);
  assertEquals(m.table.row.notice_kind, "place_cancel");
  assertEquals(m.table.row.notice_state, "pending");
  assertEquals(m.table.row.outage_retries, 0);
});

Deno.test("a pick's notice nobody heard owes the place every held time; one a person heard owes the cancel of the taken time (MESITA-5945)", async () => {
  const unheard = memoryStore(keptTableCancelled({ notice_kind: "offer_taken", reported_verdict: "confirmed" }));
  await applyCallResult(unheard.store, "conv_n", NOBODY_SPOKE);
  assertEquals(unheard.table.row.notice_kind, "place_cancel");
  // The engine reads counter_offer with no move as offer_release, every offer.
  assertEquals(unheard.table.row.reported_verdict, "counter_offer");

  const heard = memoryStore(keptTableCancelled({ notice_kind: "offer_taken", reported_verdict: "confirmed" }));
  await applyCallResult(heard.store, "conv_n", DONE_SUCCESS);
  assertEquals(heard.table.row.notice_kind, "place_cancel");
  assertEquals(heard.table.row.reported_verdict, "confirmed");
});

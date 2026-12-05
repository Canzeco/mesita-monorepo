// MESITA-5562: the call log is the record of why a ticket ended. Pins that a
// closed row is never rewritten by a later call, and that the cron's moot
// sweeps never write on the booking call.

import { assertEquals } from "jsr:@std/assert@1";
import {
  callFacts,
  callLegViews,
  closeEntry,
  failedEntry,
  keepForNewRound,
  LOG_CAP,
  MOOT_NOTICE_PATCH,
  MOOT_REMINDER_PATCH,
  nextRowNumber,
  openEntry,
  SUPERSEDED_OUTCOME,
  thisRound,
} from "./call-log.ts";
import { hadUnreadCall } from "./reservation-call-outcome.ts";
import { splitPatch } from "./reservation-split.ts";
import { validateReservationPatch } from "./reservation-doc.ts";

const T0 = new Date("2026-12-01T04:08:15.000Z");
const T1 = new Date("2026-12-01T04:20:00.000Z");

Deno.test("call log: closing a call fills its row and leaves the earlier rows as they were", () => {
  const first = closeEntry(openEntry([], "conv_1", T0), "conv_1", {
    result: "no_answer",
    outcome: "confirmed — guest didn't answer — retry in 10 min",
    now: T0,
  });
  const second = closeEntry(openEntry(first, "conv_2", T1), "conv_2", {
    result: "answered",
    outcome: "confirmed — guest notified",
    facts: callFacts({
      metadata: { start_time_unix_secs: T1.getTime() / 1000, call_duration_secs: 42 },
      analysis: { transcript_summary: " The guest confirmed. " },
    }),
    now: new Date(T1.getTime() + 5 * 60_000),
  });
  assertEquals(second[0], first[0]);
  assertEquals(second[1], {
    n: 2,
    started_at: T1.toISOString(),
    conversation_id: "conv_2",
    result: "answered",
    // The call's own end (start + duration), not the later moment it was read.
    ended_at: new Date(T1.getTime() + 42_000).toISOString(),
    duration_secs: 42,
    outcome: "confirmed — guest notified",
    summary: "The guest confirmed.",
  });
});

Deno.test("call log: a call with no row yet gets one, and a result the leg set itself is kept", () => {
  const legacy = [{ n: 1, started_at: T0.toISOString(), conversation_id: "conv_1", result: "confirmed" }];
  const kept = closeEntry(legacy, "conv_1", { outcome: "intent 1: place confirmed", now: T1 });
  assertEquals(kept[0].result, "confirmed");
  assertEquals(kept[0].ended_at, T1.toISOString());
  assertEquals(kept[0].duration_secs, null);

  const added = closeEntry(legacy, "conv_9", { result: "no_answer", outcome: "reminder — guest didn't answer", now: T1 });
  assertEquals(added.length, 2);
  assertEquals(added[1].n, 2);
  assertEquals(added[1].conversation_id, "conv_9");
});

Deno.test("call log: a refused call is one closed row, the log is capped, and every row passes the write door", () => {
  let log = failedEntry([], "placement failed: HTTP 422", "cancel notice (place) — call failed", T0);
  assertEquals(log[0].ended_at, T0.toISOString());
  for (let i = 0; i < LOG_CAP + 5; i++) log = openEntry(log, `conv_${i}`, T1);
  assertEquals(log.length, LOG_CAP);
  assertEquals(log[log.length - 1].n, LOG_CAP + 6);
  for (const key of ["attempts", "callback_log", "notice_log", "reminder_log"]) {
    assertEquals(validateReservationPatch({ [key]: log }).ok, true, key);
  }
  assertEquals(validateReservationPatch({ notice_log: [{ n: 1, started_at: "x", result: "y", duration_secs: -1, conversation_id: null }] }).ok, false);
});

Deno.test("moot sweeps: the skip note lands on its own leg, never on the booking call", () => {
  const notice = splitPatch({ ...MOOT_NOTICE_PATCH });
  assertEquals(Object.keys(notice.calls), ["notice"]);
  assertEquals(notice.calls.notice?.note, MOOT_NOTICE_PATCH.last_call_state);
  const reminder = splitPatch({ ...MOOT_REMINDER_PATCH });
  assertEquals(Object.keys(reminder.calls), ["reminder"]);
  assertEquals(reminder.calls.reminder?.note, MOOT_REMINDER_PATCH.last_call_state);
});

Deno.test("admin read: four legs in call order, each with its own note and rows", () => {
  const legs = callLegViews([
    { kind: "reminder", subkind: null, status: "skipped", note: MOOT_REMINDER_PATCH.last_call_state, log: [] },
    {
      kind: "attempt",
      subkind: null,
      status: "exhausted",
      note: "intent 1: outcome unknown (status in-progress never final) — attempts spent",
      log: [{ n: 1, started_at: T0.toISOString(), conversation_id: "conv_1", result: "unknown" }, "junk"],
    },
  ]);
  assertEquals(legs.map((l) => l.leg), ["booking", "guest_call", "notice", "reminder"]);
  assertEquals(legs[0].note, "intent 1: outcome unknown (status in-progress never final) — attempts spent");
  assertEquals(legs[0].entries.length, 1);
  assertEquals(legs[1], { leg: "guest_call", subkind: null, status: "none", note: null, entries: [] });
  assertEquals(legs[3].note, MOOT_REMINDER_PATCH.last_call_state);
});

// MESITA-5654: a lost log is data loss. A reschedule used to write
// `attempts: []` and erase what the place had already been asked.
Deno.test("reschedule: the earlier booking rows stay, closed, and the new round starts after them", () => {
  const read = closeEntry(openEntry([], "conv_1", T0), "conv_1", {
    result: "unknown",
    outcome: "intent 1: outcome unknown — counted as no answer — retrying in 10 min",
    now: T0,
  });
  const before = openEntry(read, "conv_2", T1);
  const kept = keepForNewRound(before, new Date(T1.getTime() + 60_000));

  assertEquals(kept.length, 2);
  // A closed row keeps every fact it had.
  assertEquals(kept[0], { ...read[0], earlier_round: true });
  // A call still on the line is closed where it stands: its run is orphaned.
  assertEquals(kept[1].conversation_id, "conv_2");
  assertEquals(kept[1].result, "superseded");
  assertEquals(kept[1].ended_at, new Date(T1.getTime() + 60_000).toISOString());
  assertEquals(kept[1].outcome, SUPERSEDED_OUTCOME);
  assertEquals(validateReservationPatch({ attempts: kept }).ok, true);

  // A row closed before `ended_at` existed keeps its result.
  const legacy = [{ n: 1, started_at: T0.toISOString(), conversation_id: "conv_old", result: "confirmed" }];
  assertEquals(keepForNewRound(legacy, T1), [{ ...legacy[0], earlier_round: true }]);

  // The new round: its rows take the next numbers, and an unread call of the
  // old terms does not make its first call ask "already noted?".
  assertEquals(nextRowNumber(kept), 3);
  assertEquals(hadUnreadCall(kept), true);
  assertEquals(hadUnreadCall(thisRound(kept)), false);
  const next = openEntry(kept, "conv_3", T1);
  assertEquals(next.map((e) => e.n), [1, 2, 3]);
  assertEquals(thisRound(next).map((e) => e.conversation_id), ["conv_3"]);

  // Rescheduled again: still every row, and the cap is the only thing that drops one.
  assertEquals(keepForNewRound(next, T1).length, 3);
  let long = next;
  for (let i = 0; i < LOG_CAP; i++) long = openEntry(long, `conv_x${i}`, T1);
  assertEquals(keepForNewRound(long, T1).length, LOG_CAP);
});

Deno.test("numbering: no two rows of a leg share a number, whatever the log already holds", () => {
  // A log written before MESITA-5654: the retry after a killed call repeated n.
  const old = [
    { n: 1, started_at: T0.toISOString(), conversation_id: "conv_1", result: "platform_killed" },
    { n: 2, started_at: T0.toISOString(), conversation_id: "conv_2", result: "no_answer" },
    { n: 1, started_at: T1.toISOString(), conversation_id: "conv_3", result: "no_answer" },
  ];
  assertEquals(nextRowNumber(old), 3);
  assertEquals(nextRowNumber([]), 1);
  const log = failedEntry(openEntry(old, "conv_4", T1), "placement failed: HTTP 422", "call failed", T1);
  assertEquals(log.slice(3).map((e) => e.n), [3, 4]);
});

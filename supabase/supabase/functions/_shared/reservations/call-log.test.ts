// MESITA-5562: the call log is the record of why a ticket ended. Pins that a
// closed row is never rewritten by a later call, and that the cron's moot
// sweeps never write on the booking call.

import { assertEquals } from "jsr:@std/assert@1";
import {
  callFacts,
  callLegViews,
  closeEntry,
  failedEntry,
  LOG_CAP,
  MOOT_NOTICE_PATCH,
  MOOT_REMINDER_PATCH,
  openEntry,
} from "./call-log.ts";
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

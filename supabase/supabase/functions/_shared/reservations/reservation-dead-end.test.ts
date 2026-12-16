// Run: deno test supabase/functions/_shared/reservations/reservation-dead-end.test.ts
//
// A reservation always moves (MESITA-3619): every booking dead end ends the
// ticket in a terminal state and tells the guest — and a run whose ticket
// moved on tells nobody.

import { assertEquals } from "jsr:@std/assert@1";
import {
  type DeadEnd,
  deadEndOutcome,
  deadEndPatch,
  endAtDeadEnd,
  notBookedCall,
} from "./reservation-dead-end.ts";
import { validateReservationPatch } from "./reservation-validate.ts";
import { END_REASONS } from "./reservation-shape.ts";
import type { ReservationOutcome } from "./reservation-notification.ts";

const ALL: DeadEnd[] = ["no_number", "test_no_phone", "no_line", "outage", "no_key", "crash", "expired", "closed", "no_answer", "offer_unanswered"];

Deno.test("every dead end is terminal: nothing scheduled, and with no guest named no guest call", () => {
  for (const d of ALL) {
    const p = deadEndPatch(d, "why");
    assertEquals(["unreachable", "unresolved"].includes(p.state as string), true, d);
    assertEquals(p.attempts_state, "exhausted", d);
    assertEquals((END_REASONS as readonly unknown[]).includes(p.end_reason), true, d);
    assertEquals(p.next_attempt_at, null, d);
    assertEquals(p.callback_state, "skipped", d);
    assertEquals(p.callback_next_attempt_at, null, d);
    assertEquals(validateReservationPatch(p).ok, true, d);
  }
  assertEquals(deadEndOutcome("no_answer"), "unreachable");
  assertEquals(deadEndOutcome("no_number"), "unresolved");
});

Deno.test("dead end → terminal state + one notification", async () => {
  const writes: Record<string, unknown>[] = [];
  const told: ReservationOutcome[] = [];
  const ended = await endAtDeadEnd(
    {
      write: (p) => (writes.push(p), Promise.resolve(true)),
      notify: (o) => (told.push(o), Promise.resolve()),
    },
    "outage",
    "intent 1: platform outage persisted — ended",
    { call_attempts: 0 },
  );
  assertEquals(ended, true);
  assertEquals(writes.length, 1);
  assertEquals(writes[0].state, "unresolved");
  assertEquals(writes[0].call_attempts, 0);
  assertEquals(told, ["unresolved"]);
});

Deno.test("a ticket that moved on is not ended and the guest is not told", async () => {
  const told: ReservationOutcome[] = [];
  const ended = await endAtDeadEnd(
    { write: () => Promise.resolve(false), notify: (o) => (told.push(o), Promise.resolve()) },
    "no_answer",
    "no answer after 2 intents",
  );
  assertEquals(ended, false);
  assertEquals(told, []);
});

// ── MESITA-5920: one guest-call rule for every end without a table ─────────

const ZONE = "America/Mexico_City"; // UTC-6, no DST
const NOON = new Date("2026-11-10T18:00:00Z"); // 12:00 local
const NIGHT = new Date("2026-11-11T05:00:00Z"); // 23:00 local
const TABLE = "2026-11-12T02:00:00.000Z"; // 20:00 local, the next day

Deno.test("every dead end rings an App + call guest before the table, except no_key", () => {
  for (const d of ALL) {
    const p = deadEndPatch(d, "why", {}, { consumerNotify: "call", zone: ZONE, reservedAt: TABLE, now: NOON });
    assertEquals(validateReservationPatch(p).ok, true, d);
    assertEquals(p.state, deadEndOutcome(d), d);
    assertEquals(p.attempts_state, "exhausted", d);
    if (d === "no_key") {
      // a2 dials with the same key: the app is the only way to tell them.
      assertEquals(p.callback_state, "skipped", d);
      continue;
    }
    assertEquals(p.callback_state, "scheduled", d);
    assertEquals(p.callback_next_attempt_at, NOON.toISOString(), d);
    assertEquals(p.callback_attempts, 0, d);
    assertEquals(p.last_call_state, "why — a2 tells the guest", d);
  }
});

Deno.test("an app guest is told in the app only, at every dead end", () => {
  for (const notify of ["app", null, undefined]) {
    for (const d of ALL) {
      const p = deadEndPatch(d, "why", {}, { consumerNotify: notify, zone: ZONE, reservedAt: TABLE, now: NOON });
      assertEquals(p.callback_state, "skipped", `${d} ${notify}`);
      assertEquals(p.callback_next_attempt_at, null, `${d} ${notify}`);
    }
  }
});

Deno.test("no guest call is scheduled at or after the table's time", () => {
  // The table is now, or behind us.
  for (const reservedAt of [NOON.toISOString(), "2026-11-10T17:00:00Z"]) {
    const p = deadEndPatch("expired", "why", {}, { consumerNotify: "call", zone: ZONE, reservedAt, now: NOON });
    assertEquals(p.callback_state, "skipped", reservedAt);
  }
  // At 23:00 the call waits for 09:00, after a 01:00 table, so none.
  const late = deadEndPatch("no_answer", "why", {}, {
    consumerNotify: "call",
    zone: ZONE,
    reservedAt: "2026-11-11T07:00:00Z",
    now: NIGHT,
  });
  assertEquals(late.callback_state, "skipped");
  // Held to 09:00 when the table is later than that.
  const held = deadEndPatch("no_answer", "why", {}, { consumerNotify: "call", zone: ZONE, reservedAt: TABLE, now: NIGHT });
  assertEquals(held.callback_state, "scheduled");
  assertEquals(held.callback_next_attempt_at, "2026-11-11T15:00:00.000Z");
  assertEquals(held.last_call_state, "why — a2 tells the guest at 09:00");
});

Deno.test("notBookedCall rings only on an end without a table", () => {
  const guest = { consumerNotify: "call", zone: ZONE, reservedAt: TABLE, now: NOON };
  for (const s of ["declined", "unreachable", "unresolved"]) {
    assertEquals(notBookedCall(s, guest, "x")?.patch.callback_state, "scheduled", s);
  }
  for (const s of ["pending", "confirmed", "cancelled", undefined]) {
    assertEquals(notBookedCall(s, guest, "x"), null, String(s));
  }
});

Deno.test("endAtDeadEnd writes the guest call with the end, in one write", async () => {
  const writes: Record<string, unknown>[] = [];
  const told: ReservationOutcome[] = [];
  await endAtDeadEnd(
    { write: (p) => (writes.push(p), Promise.resolve(true)), notify: (o) => (told.push(o), Promise.resolve()) },
    "no_number",
    "no number to dial (google)",
    {},
    { consumerNotify: "call", zone: ZONE, reservedAt: TABLE, now: NOON },
  );
  assertEquals(writes.length, 1);
  assertEquals(writes[0].state, "unresolved");
  assertEquals(writes[0].callback_state, "scheduled");
  assertEquals(told, ["unresolved"]);
});

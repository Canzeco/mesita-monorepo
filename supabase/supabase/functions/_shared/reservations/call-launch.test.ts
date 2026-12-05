// A cancel that lands while a notice about the live table is claimed but not
// yet placed (MESITA-5927): the cancel cannot arm its own notice (MESITA-5919),
// the reaper puts the claim back with no outcome, and the engine must still
// leave the side that did not cancel told about it. Data-loss class: a place
// never told is a Mesita-made no-show.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { cancelNoticeInstead, noticeGate } from "./call-launch.ts";
import { REAP_UNPLACED, reaperTakes } from "./reservation-call-outcome.ts";
import { type FlatGuard, validateReservationPatch } from "./reservation-doc.ts";

type Row = Record<string, unknown>;

/** The write door's semantics, in memory: equality matches plus `in` guards;
 *  the patch lands only when every one holds. */
function guardedWrite(row: Row, patch: Row, match: Record<string, string>, guards: FlatGuard[]): boolean {
  for (const [k, v] of Object.entries(match)) if (row[k] !== v) return false;
  for (const g of guards) {
    if (g.op !== "in") throw new Error(`test door has no ${g.op}`);
    if (!(g.v as unknown[]).includes(row[g.field])) return false;
  }
  Object.assign(row, patch);
  return true;
}

/** The engine's cancel_notice gate as launchReservationCall runs it: turn a
 *  live-table notice on a cancelled ticket into the owed cancel, then ask the
 *  gate. Returns what it would ring, or null. */
function launch(row: Row): string | null {
  const instead = cancelNoticeInstead(row as { state: string; notice_kind: string | null; cancelled_by?: string | null });
  if (instead && !guardedWrite(row, instead.patch, instead.match, instead.guards)) return null;
  const gate = noticeGate(String(row.state), (row.notice_kind ?? null) as string | null);
  if (!gate.ring) return null;
  // claimNoticeLeg: pending/scheduled → running.
  if (!["pending", "scheduled"].includes(String(row.notice_state))) return null;
  row.notice_state = "running";
  return String(row.notice_kind);
}

/** A confirmed table whose kept-table notice the engine claimed; its worker
 *  died before the call was placed. */
function claimedKeptTable(over: Row = {}): Row {
  return {
    state: "confirmed",
    cancelled_by: null,
    notice_kind: "change_declined",
    notice_state: "running",
    notice_conversation_id: null,
    notice_attempts: 2,
    notice_next_at: null,
    ...over,
  };
}

/** cancelTicket's two writes, in memory: the notice is armed only when none is
 *  dialing; the cancel lands either way. */
function cancel(row: Row, by: "consumer" | "business"): void {
  row.state = "cancelled";
  row.cancelled_by = by;
  if (row.notice_state !== "running") {
    Object.assign(row, {
      notice_kind: by === "business" ? "guest_cancel" : "place_cancel",
      notice_state: "pending",
      notice_attempts: 0,
    });
  }
}

/** The reaper's notice rule on a stale unplaced claim. */
function reap(row: Row): void {
  assert(reaperTakes(row));
  const rule = REAP_UNPLACED.find((r) => r.leg === "notice")!;
  Object.assign(row, rule.patch, { notice_next_at: "now" });
}

Deno.test("a guest who cancels while the kept-table notice is claimed but not placed leaves the place told about the cancel (MESITA-5927)", () => {
  const row = claimedKeptTable();
  cancel(row, "consumer");
  // The cancel could not arm its notice: one was claimed.
  assertEquals(row.notice_kind, "change_declined");
  reap(row);
  assertEquals(row.notice_state, "scheduled");
  // The cron wakes it; the engine rings the place about the cancel, from a
  // fresh ladder.
  assertEquals(launch(row), "place_cancel");
  assertEquals(row.notice_attempts, 0);
  assertEquals(row.notice_state, "running");
});

Deno.test("a pick's notice put back on a ticket cancelled meanwhile rings the cancel, not a moot skip (MESITA-5927)", () => {
  const row = claimedKeptTable({ notice_kind: "offer_taken" });
  cancel(row, "consumer");
  reap(row);
  assertEquals(launch(row), "place_cancel");
});

Deno.test("a place that calls the table off while the kept-table notice is claimed leaves the guest told (MESITA-5927)", () => {
  const row = claimedKeptTable();
  cancel(row, "business");
  reap(row);
  assertEquals(launch(row), "guest_cancel");
});

Deno.test("two engines woken at once on the put-back notice ring one cancel call (MESITA-5927)", () => {
  const row = claimedKeptTable();
  cancel(row, "consumer");
  reap(row);
  // Both read the ticket before either wrote.
  const read = structuredClone(row);
  const a = cancelNoticeInstead(read as { state: string; notice_kind: string | null })!;
  const b = cancelNoticeInstead(read as { state: string; notice_kind: string | null })!;
  assert(guardedWrite(row, a.patch, a.match, a.guards));
  row.notice_state = "running"; // a's claim
  // b's turn is guarded on the kind it read: it changes nothing.
  const before = structuredClone(row);
  assert(!guardedWrite(row, b.patch, b.match, b.guards));
  assertEquals(row, before);
});

Deno.test("a notice still dialing, or on a live table, is never turned (MESITA-5927)", () => {
  // Dialing: the call's own outcome arms the cancel (MESITA-5925).
  const dialing = claimedKeptTable({ state: "cancelled", cancelled_by: "consumer" });
  const t = cancelNoticeInstead(dialing as { state: string; notice_kind: string | null })!;
  assert(!guardedWrite(dialing, t.patch, t.match, t.guards));
  assertEquals(dialing.notice_kind, "change_declined");
  // Live, or ended otherwise: nothing owed instead.
  assertEquals(cancelNoticeInstead({ state: "confirmed", notice_kind: "change_declined" }), null);
  assertEquals(cancelNoticeInstead({ state: "pending", notice_kind: "offer_taken" }), null);
  assertEquals(cancelNoticeInstead({ state: "cancelled", notice_kind: "place_cancel" }), null);
});

Deno.test("the turn's patch passes the write door", () => {
  const t = cancelNoticeInstead({ state: "cancelled", notice_kind: "change_declined", cancelled_by: "agent" })!;
  assertEquals(t.kind, "place_cancel");
  assert(validateReservationPatch(t.patch).ok);
});

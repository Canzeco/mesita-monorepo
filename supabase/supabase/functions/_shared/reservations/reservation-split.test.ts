// The flat ticket ↔ three tables map (MESITA-5451): a wrong map loses call
// state, so the read-back and the select rewrite are pinned.
import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  type CallRow,
  type ChangeRow,
  CALL_FIELDS,
  CHANGE_FIELDS,
  flattenLegs,
  MOVED_FIELDS,
  splitPatch,
  ticketSelect,
} from "./reservation-split.ts";

Deno.test("split: the 32 moved fields, each on one table", () => {
  assertEquals(Object.keys(CALL_FIELDS).length + 1 + Object.keys(CHANGE_FIELDS).length, 32);
  assertEquals(MOVED_FIELDS.size, 32);
});

Deno.test("split: ticketSelect drops moved fields, keeps embeds, adds id", () => {
  assertEquals(
    ticketSelect("state, attempts_state, consumer:consumers(full_name, phone), change_state"),
    "id, state:status, consumer:consumers(full_name, phone)",
  );
  assertEquals(ticketSelect("id, state"), "id, state:status");
});

Deno.test("split: a ticket with no rows reads the old defaults; the newest change and note win", () => {
  const select = "state, attempts_state, attempts_planned, notice_state, reminder_state, last_call_state, change_state, change_party_size";
  const [bare] = flattenLegs<Record<string, unknown>>([{ id: "a", state: "pending" }], select, [], []);
  assertEquals(bare, {
    state: "pending",
    attempts_state: "idle",
    attempts_planned: 2,
    notice_state: "none",
    reminder_state: "idle",
    last_call_state: null,
    change_state: "none",
    change_party_size: null,
  });

  const call = (kind: string, note: string | null, at: string): CallRow => ({
    reservation_id: "a", kind, subkind: null, status: kind === "attempt" ? "answered" : "scheduled",
    attempts: 1, planned: 0, next_at: null, last_at: null, conversation_id: null, log: [], note, updated_at: at,
  });
  const change = (id: string, status: string, at: string, party: number): ChangeRow => ({
    id, reservation_id: "a", status, reserved_at: null, party_size: party, note: null,
    proposed_at: at, expires_at: null, answered_at: null,
  });
  const [row] = flattenLegs<Record<string, unknown>>(
    [{ id: "a", state: "confirmed" }],
    "id, " + select,
    [call("attempt", "older", "2026-09-01T10:00:00Z"), call("callback", "newer", "2026-09-01T11:00:00Z")],
    [change("c1", "replaced", "2026-09-01T09:00:00Z", 3), change("c2", "proposed", "2026-09-01T12:00:00Z", 4)],
  );
  assertEquals(row.attempts_state, "answered");
  assertEquals(row.last_call_state, "newer");
  assertEquals(row.change_state, "proposed");
  assertEquals(row.change_party_size, 4);
  assertEquals(row.id, "a");
});

Deno.test("split: a change is never un-proposed", () => {
  assertThrows(() => splitPatch({ change_state: "none" }));
});

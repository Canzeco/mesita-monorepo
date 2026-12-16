// MESITA-5546: both reservation lists answer `ticket_status`, the ticket's one
// status from the catalog, beside the older `state` and `attempts_state`.

import { assertEquals } from "jsr:@std/assert@1";
import { PASSED_GRACE_MS } from "./reservation-shape.ts";
import { withTicketStatus } from "./reservation-list.ts";
import { RESERVATION_COMPLETED_AFTER_MS, STORED_STATUSES, TICKET_CATALOG } from "../tickets/catalog.ts";

const NOW = Date.parse("2026-12-04T18:00:00Z");
const HOUR = 3600_000;
const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();
const status = (state: string, attempts_state: string | null, reserved_at: string) =>
  withTicketStatus({ state, attempts_state, reserved_at }, NOW).ticket_status;

Deno.test("ticket_status: a pending ticket reads calling while its call runs, and pending again when it ends", () => {
  const ticket = { id: "t1", state: "pending", reserved_at: at(24 * HOUR) };
  assertEquals(withTicketStatus({ ...ticket, attempts_state: "idle" }, NOW).ticket_status, "pending");
  assertEquals(withTicketStatus({ ...ticket, attempts_state: "running" }, NOW).ticket_status, "calling");
  // The call ended with no answer: a retry is scheduled.
  assertEquals(withTicketStatus({ ...ticket, attempts_state: "scheduled" }, NOW).ticket_status, "pending");
  assertEquals(withTicketStatus({ ...ticket, attempts_state: "idle" }, NOW).ticket_status, "pending");
  assertEquals(withTicketStatus({ ...ticket, attempts_state: null }, NOW).ticket_status, "pending");
});

Deno.test("ticket_status: the seven statuses from the stored state, the call and the time", () => {
  assertEquals(status("confirmed", "idle", at(24 * HOUR)), "confirmed");
  // Still at the table inside the grace; Completed after it.
  assertEquals(status("confirmed", "idle", at(-PASSED_GRACE_MS + 1000)), "confirmed");
  assertEquals(status("confirmed", "idle", at(-PASSED_GRACE_MS - 1000)), "completed");
  assertEquals(status("declined", "idle", at(24 * HOUR)), "declined");
  assertEquals(status("cancelled", "idle", at(24 * HOUR)), "cancelled");
  assertEquals(status("unreachable", "idle", at(24 * HOUR)), "cancelled");
  assertEquals(status("unresolved", "idle", at(-HOUR)), "expired");
  // Pending past its time is over, even with a call still marked running.
  assertEquals(status("pending", "idle", at(-1000)), "expired");
  assertEquals(status("pending", "running", at(-1000)), "expired");
  // A call on the line only shows on a pending ticket.
  assertEquals(status("confirmed", "running", at(24 * HOUR)), "confirmed");
  assertEquals(status("cancelled", "running", at(24 * HOUR)), "cancelled");
});

Deno.test("ticket_status: every stored state answers a reservation key of the catalog", () => {
  const keys: string[] = TICKET_CATALOG.reservation.map((s) => s.key);
  for (const state of STORED_STATUSES.reservation) {
    for (const attempts of ["idle", "running", "scheduled", null]) {
      for (const when of [at(24 * HOUR), at(-HOUR), at(-24 * HOUR)]) {
        const got = status(state, attempts, when);
        assertEquals(got !== null && keys.includes(got), true, `${state}/${attempts}/${when} -> ${got}`);
      }
    }
  }
  assertEquals(status("no_such_state", "idle", at(HOUR)), null);
});

Deno.test("ticket_status: the row's own fields ride on unchanged", () => {
  const row = { id: "t1", state: "pending", attempts_state: "running", reserved_at: at(HOUR), party_size: 2 };
  assertEquals(withTicketStatus(row, NOW), { ...row, ticket_status: "calling", pending_until: at(HOUR) });
  const done = { id: "t2", state: "confirmed", attempts_state: "idle", reserved_at: at(HOUR) };
  assertEquals(withTicketStatus(done, NOW), { ...done, ticket_status: "confirmed", pending_until: null });
});

// MESITA-5917: the guest asked for 20:00, the place offered 21:30. The offer
// waits until 21:00 (30 min before it), so the ticket reads Pending until then.
const MX = { timezone: "America/Mexico_City" }; // UTC-6
const asked20 = "2026-12-05T02:00:00.000Z"; // 20:00 local on Dec 4
const offer = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  state: "pending",
  attempts_state: "answered",
  reported_verdict: "counter_offer",
  reserved_at: asked20,
  alternatives: [{ time: "21:30" }],
  place: MX,
  ...over,
});
const local = (hhmm: string) => Date.parse(`2026-12-05T0${Number(hhmm.slice(0, 2)) - 18}:${hhmm.slice(3)}:00.000Z`);

Deno.test("ticket_status: an open counter-offer for a later time reads Pending until 30 min before it (MESITA-5917)", () => {
  assertEquals(withTicketStatus(offer(), local("20:30")).ticket_status, "pending");
  assertEquals(withTicketStatus(offer(), local("20:30")).pending_until, "2026-12-05T03:00:00.000Z");
  assertEquals(withTicketStatus(offer(), local("20:59")).ticket_status, "pending");
  assertEquals(withTicketStatus(offer(), local("21:01")).ticket_status, "expired");
});

Deno.test("ticket_status: a pending ticket with no open offer still reads Expired at its time (MESITA-5917)", () => {
  // The call that brought the offer is gone: a new round is scheduled.
  assertEquals(withTicketStatus(offer({ attempts_state: "scheduled" }), local("20:01")).ticket_status, "expired");
  assertEquals(withTicketStatus(offer({ reported_verdict: null }), local("20:01")).ticket_status, "expired");
  assertEquals(withTicketStatus(offer({ reported_verdict: null }), local("20:01")).pending_until, asked20);
  // An offer earlier than the time asked never ends the ticket before it.
  const earlier = offer({ alternatives: [{ time: "19:00" }] });
  assertEquals(withTicketStatus(earlier, local("19:30")).ticket_status, "pending");
  assertEquals(withTicketStatus(earlier, local("20:01")).ticket_status, "expired");
});

Deno.test("ticket_status: Completed starts when the lists' derived Passed does", () => {
  assertEquals(RESERVATION_COMPLETED_AFTER_MS, PASSED_GRACE_MS);
});

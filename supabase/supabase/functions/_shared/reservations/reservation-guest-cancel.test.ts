// MESITA-5917: the guest's cancel door closes where the list's Pending ends.
// While the place's counter-offer is open the place still holds the times it
// offered, so the guest may cancel until the offer's deadline, and the
// cancel tells the place to free them (cancelAsGuest: a counter_offer
// verdict sends the place_cancel notice).

import { assertEquals } from "jsr:@std/assert@1";
import { cancelGate } from "./reservation-cancel.ts";
import { type GuestCancelRow, guestCancelUntil } from "./reservation-guest-cancel.ts";
import { withTicketStatus } from "./reservation-list.ts";

const ZONE = "America/Mexico_City"; // UTC-6
// Asked for 20:00 local; the place offered 21:30, so the offer waits until 21:00.
const row = (over: Partial<GuestCancelRow> = {}): GuestCancelRow => ({
  id: "t1",
  state: "pending",
  reserved_at: "2026-12-05T02:00:00.000Z",
  consumer_id: "c1",
  reference_code: "12345678",
  reported_verdict: "counter_offer",
  modification_of: null,
  attempts_state: "answered",
  alternatives: [{ time: "21:30" }],
  place_id: "p1",
  ...over,
});
/** The app door's gate: cancelAsGuest judges cancel_until (guestCancelUntil). */
const cancelDoorClosed = (r: GuestCancelRow, zone: string, nowMs: number) =>
  cancelGate(r.state, guestCancelUntil(r, zone), nowMs)?.kind === "refused";
const at2030 = Date.parse("2026-12-05T02:30:00.000Z");
const at2101 = Date.parse("2026-12-05T03:01:00.000Z");

Deno.test("guest cancel: an open later offer keeps the door open until its deadline", () => {
  assertEquals(cancelDoorClosed(row(), ZONE, at2030), false);
  assertEquals(cancelDoorClosed(row(), ZONE, at2101), true);
});

Deno.test("guest cancel: with no open offer the door closes at the ticket's time", () => {
  assertEquals(cancelDoorClosed(row({ reported_verdict: null }), ZONE, at2030), true);
  assertEquals(cancelDoorClosed(row({ attempts_state: "scheduled" }), ZONE, at2030), true);
  assertEquals(cancelDoorClosed(row({ state: "confirmed", reported_verdict: "confirmed" }), ZONE, at2030), true);
  assertEquals(cancelDoorClosed(row({ reported_verdict: null }), ZONE, Date.parse("2026-12-05T01:59:00.000Z")), false);
});

Deno.test("guest cancel: the door and the list's Pending end at the same instant", () => {
  for (const nowMs of [at2030, Date.parse("2026-12-05T03:00:00.000Z"), at2101]) {
    const r = row();
    const listed = withTicketStatus({ ...r, place: { timezone: ZONE } }, nowMs).ticket_status;
    assertEquals(cancelDoorClosed(r, ZONE, nowMs), listed === "expired", new Date(nowMs).toISOString());
  }
});

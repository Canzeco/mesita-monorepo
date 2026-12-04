import { assertEquals } from "jsr:@std/assert@1";
import { billState, type BillRow, endedOf, goneSeconds, guestBillView, isLive, otherQuiet, readCents, silentSide, readOpenBy, readSignInBy, staffBillView } from "./pay-bill.ts";

const NOW = Date.parse("2026-11-24T12:00:00Z");
const later = "2026-11-24T12:10:00Z";
const before = "2026-11-24T11:50:00Z";
const bill: BillRow = {
  id: "b", consumer_id: "c", place_id: "p", livemode: false, currency: "mxn", status: "sent", version: 1,
  bill_cents: 50000, tip_cents: 5000, expires_at: later, created_at: before, updated_at: before,
  received_version: null, took_cents: null, left_by: null,
  deadline_at: later, ended_by: null, not_mine: false,
  quote: {
    line: "welcome", credit_cents: 20000, outside_bill_cents: 30000,
    tip_cents: 5000, outside_cents: 35000, cashback_bps: 1000, cashback_cents: 3000,
  },
  tender: null, credit_cents: null, cash_cents: null, card_cents: null, held_at: null, charging_at: null,
  paid_at: null, needs_review_at: null, ending_at: null, end_reason: null, ticket: null,
};
// MESITA-5452: the guest's Pay writes the payment onto the bill itself.
const acc: BillRow = { ...bill, status: "accepted", tender: "cash", credit_cents: 20000, cash_cents: 35000, card_cents: 0, held_at: before };

Deno.test("one row is the truth, before and after the guest's Pay", () => {
  assertEquals(billState(bill, NOW), "sent");
  assertEquals(billState({ ...bill, deadline_at: before }, NOW), "expired");
  assertEquals(billState(acc, NOW), "accepted");
  assertEquals(billState({ ...acc, deadline_at: before }, NOW), "expired");
  assertEquals(billState({ ...acc, deadline_at: before, charging_at: before }, NOW), "confirming");
  assertEquals(billState({ ...acc, status: "paid", paid_at: before }, NOW), "paid");
  assertEquals(billState({ ...acc, status: "cancelled", end_reason: "rejected", ended_by: "waiter" }, NOW), "cancelled");
  assertEquals(billState({ ...acc, status: "expired", end_reason: "expired", ended_by: "timer" }, NOW), "expired");
});

Deno.test("the app's attempt and tab ids are the bill's own id", () => {
  assertEquals([guestBillView(bill, NOW).attempt_id, guestBillView(bill, NOW).tab_id], [null, null]);
  assertEquals([guestBillView(acc, NOW).attempt_id, guestBillView(acc, NOW).tab_id], ["b", null]);
  const paid = guestBillView({ ...acc, status: "paid", paid_at: before }, NOW);
  assertEquals([paid.attempt_id, paid.tab_id, paid.state], ["b", "b", "paid"]);
});

Deno.test("the waiter reads what to collect once the bill is sent, never the cashback", () => {
  const o = staffBillView({ ...bill, status: "open" }, NOW);
  assertEquals([o.credit_cents, o.outside_cents], [0, null]);
  const v = staffBillView(bill, NOW);
  assertEquals([v.credit_cents, v.outside_cents], [20000, 35000]);
  assertEquals("cashback_cents" in v, false);
  const a = staffBillView(acc, NOW);
  assertEquals([a.credit_cents, a.outside_cents], [20000, 35000]);
});

Deno.test("the waiter is ready only on the version on screen", () => {
  assertEquals(staffBillView({ ...bill, received_version: 1 }, NOW).waiter_ready, true);
  assertEquals(staffBillView({ ...bill, version: 2, received_version: 1 }, NOW).waiter_ready, false);
  assertEquals(billState({ ...acc, ending_at: before }, NOW), "cancelled");
});

Deno.test("what opens a bill", () => {
  const id = "00000000-0000-4000-8000-0000000a4833";
  assertEquals(readOpenBy({ code: "012345" }), null);
  assertEquals(readOpenBy({ token: "nope" }), null);
  assertEquals(readOpenBy({ again_bill_id: id }), { kind: "again", billId: id });
  assertEquals(readSignInBy({ code: "012345" }), null);
  assertEquals(readSignInBy({ bill_id: id }), { kind: "bill", billId: id });
  assertEquals([readCents(0, 1), readCents(0, 0), readCents(1.5, 1), readCents("5", 1)], [null, 0, null, null]);
});

// MESITA-5236: one clock, and who ended it.
Deno.test("the ticket's clock covers every live status, declined too", () => {
  for (const status of ["open", "sent", "declined"] as const) {
    assertEquals(billState({ ...bill, status }, NOW), status);
    assertEquals(billState({ ...bill, status, deadline_at: before }, NOW), "expired");
  }
  assertEquals(isLive("declined"), true);
  assertEquals(isLive("confirming"), true);
  assertEquals(isLive("expired"), false);
  assertEquals(isLive("cancelled"), false);
});

Deno.test("who ended it decides the state", () => {
  const ended = { ...bill, status: "cancelled" as const };
  assertEquals(billState({ ...ended, ended_by: "timer" }, NOW), "expired");
  assertEquals(billState({ ...ended, ended_by: "guest" }, NOW), "cancelled");
  assertEquals(billState({ ...ended, ended_by: "waiter" }, NOW), "cancelled");
  assertEquals(billState({ ...ended, left_by: "waiter" }, NOW), "cancelled");
  // Paid wins; a payment going through is never ended.
  assertEquals(billState({ ...acc, status: "paid", ended_by: "guest" }, NOW), "paid");
  assertEquals(billState({ ...acc, deadline_at: before, charging_at: before }, NOW), "confirming");
});

Deno.test("both screens read one clock and the ending", () => {
  const v = guestBillView({ ...acc, status: "cancelled", ended_by: "waiter", end_reason: "rejected" }, NOW);
  assertEquals([v.expires_at, v.deadline_at, v.ended_by, v.state], [later, later, "waiter", "cancelled"]);
  const w = staffBillView({ ...bill, took_cents: 35000, status: "cancelled", ended_by: "timer" }, NOW);
  assertEquals([w.took_cents, w.state], [35000, "expired"]);
});

Deno.test("the guest's notification names what ended it", () => {
  assertEquals(endedOf("waiter"), { ended: "waiter", left: null });
  assertEquals(endedOf("timer"), { ended: "timer", left: null });
  assertEquals(endedOf("left:waiter"), { ended: "left", left: "waiter" });
  assertEquals(endedOf("left:guest"), { ended: "left", left: "guest" });
});

// MESITA-5271: whose turn it is, and the guest's extra slack.
Deno.test("a silent guest gets three minutes, a silent waiter one", () => {
  assertEquals(goneSeconds("waiter"), 180); // the waiter's poll judges the guest
  assertEquals(goneSeconds("guest"), 60); // the guest's poll judges the waiter
});

Deno.test("the other phone is quiet only on its turn, counted from Send", () => {
  const at = (s: number) => new Date(NOW - s * 1000).toISOString();
  // Sent 40 s ago; the guest last polled 5 minutes ago (phone locked while the waiter typed).
  const sent = { ...bill, status: "sent" as const, updated_at: at(40), guest_seen_at: at(300), waiter_seen_at: at(1) };
  assertEquals(otherQuiet(sent, "waiter", NOW), { quiet_s: 40, closes_in_s: 140 });
  // The guest polled 3 s ago: nothing to say.
  assertEquals(otherQuiet({ ...sent, guest_seen_at: at(3) }, "waiter", NOW), null);
  // Before Send the guest is never watched; the waiter is.
  const open = { ...sent, status: "open" as const, updated_at: at(200), waiter_seen_at: at(30) };
  assertEquals(otherQuiet(open, "waiter", NOW), null);
  assertEquals(otherQuiet(open, "guest", NOW), { quiet_s: 30, closes_in_s: 30 });
  // The waiter tapped Receive: they may walk away.
  assertEquals(otherQuiet({ ...sent, received_version: 1 }, "guest", NOW), null);
  // The guest tapped Pay: the guest may pocket the phone, the waiter is watched.
  const paid = { ...sent, status: "accepted" as const, waiter_seen_at: at(70) };
  assertEquals(otherQuiet(paid, "waiter", NOW), null);
  assertEquals(otherQuiet(paid, "guest", NOW), { quiet_s: 40, closes_in_s: 20 });
  // Confirming and ended tickets are never "quiet".
  assertEquals(otherQuiet({ ...paid, charging_at: at(2) }, "guest", NOW), null);
  assertEquals(otherQuiet({ ...sent, ended_by: "waiter" }, "waiter", NOW), null);
  // A 15 s gap is a slow poll, not a silent phone.
  assertEquals(otherQuiet({ ...sent, guest_seen_at: at(15) }, "waiter", NOW), null);
  // The 10:00 runs out before the silence would: say nothing, the clock is on screen.
  assertEquals(otherQuiet({ ...sent, deadline_at: new Date(NOW + 30_000).toISOString() }, "waiter", NOW), null);
});

// MESITA-5273: the cron's read of a ticket nobody polls.
Deno.test("the silent sweep ends the side whose turn it is, past its limit", () => {
  const at = (s: number) => new Date(NOW - s * 1000).toISOString();
  const sent = { ...bill, status: "sent" as const, updated_at: at(200), guest_seen_at: at(200), waiter_seen_at: at(200) };
  // Both gone 200 s after Send: the waiter's 60 s ran out first.
  assertEquals(silentSide(sent, NOW), "waiter");
  // The waiter tapped Receive: only the guest is watched, 180 s.
  assertEquals(silentSide({ ...sent, received_version: 1 }, NOW), "guest");
  assertEquals(silentSide({ ...sent, received_version: 1, updated_at: at(100), guest_seen_at: at(100) }, NOW), null);
  // Before Send only the waiter is watched.
  assertEquals(silentSide({ ...sent, status: "open" as const, waiter_seen_at: at(30), updated_at: at(30) }, NOW), null);
  // Past its clock it is the timer's.
  assertEquals(silentSide({ ...sent, deadline_at: at(1) }, NOW), null);
});

Deno.test("a payment past the review cap reads checking", () => {
  const charging = { ...acc, charging_at: before };
  assertEquals(guestBillView(charging, NOW).checking, false);
  assertEquals(guestBillView({ ...charging, needs_review_at: before }, NOW).checking, true);
});

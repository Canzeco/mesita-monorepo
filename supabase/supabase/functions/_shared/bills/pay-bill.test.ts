import { assertEquals } from "jsr:@std/assert@1";
import { billState, type BillRow, endedOf, goneSeconds, guestBillView, isLive, orphanEnder, otherQuiet, readCents, silentSide, readOpenBy, readSignInBy, staffBillView } from "./pay-bill.ts";

const NOW = Date.parse("2026-11-24T12:00:00Z");
const later = "2026-11-24T12:10:00Z";
const before = "2026-11-24T11:50:00Z";
const att = { status: "due" as const, charging_at: null, end_reason: null, expires_at: later, tab_id: null };
const bill: BillRow = {
  id: "b", consumer_id: "c", place_id: "p", livemode: false, currency: "mxn", status: "sent", version: 1,
  bill_cents: 50000, tip_cents: 5000, attempt_id: null, expires_at: later, updated_at: before,
  received_version: null, took_cents: null, left_by: null,
  deadline_at: later, ended_by: null, not_mine: false,
  quote: {
    line: "welcome", credit_cents: 20000, outside_bill_cents: 30000,
    tip_cents: 5000, outside_cents: 35000, cashback_bps: 1000, cashback_cents: 3000,
  },
};

Deno.test("the attempt is the truth once accepted", () => {
  assertEquals(billState(bill, null, NOW), "sent");
  assertEquals(billState({ ...bill, deadline_at: before }, null, NOW), "expired");
  const acc = { ...bill, status: "accepted" as const };
  assertEquals(billState(acc, att, NOW), "accepted");
  assertEquals(billState({ ...acc, deadline_at: before }, { ...att, expires_at: before }, NOW), "expired");
  assertEquals(billState({ ...acc, deadline_at: before }, { ...att, charging_at: before, expires_at: before }, NOW), "confirming");
  assertEquals(billState(acc, { ...att, status: "closed" }, NOW), "paid");
  assertEquals(billState(acc, { ...att, status: "released", end_reason: "rejected" }, NOW), "cancelled");
});

Deno.test("the waiter reads what to collect once the bill is sent, never the cashback", () => {
  const o = staffBillView({ ...bill, status: "open" }, null, NOW);
  assertEquals([o.credit_cents, o.outside_cents], [0, null]);
  const v = staffBillView(bill, null, NOW);
  assertEquals([v.credit_cents, v.outside_cents], [20000, 35000]);
  assertEquals("cashback_cents" in v, false);
  const a = staffBillView({ ...bill, status: "accepted" }, att, NOW);
  assertEquals([a.credit_cents, a.outside_cents], [20000, 35000]);
});

Deno.test("the waiter is ready only on the version on screen", () => {
  assertEquals(staffBillView({ ...bill, received_version: 1 }, null, NOW).waiter_ready, true);
  assertEquals(staffBillView({ ...bill, version: 2, received_version: 1 }, null, NOW).waiter_ready, false);
  assertEquals(billState({ ...bill, status: "accepted" }, { ...att, ending_at: before }, NOW), "cancelled");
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
    assertEquals(billState({ ...bill, status }, null, NOW), status);
    assertEquals(billState({ ...bill, status, deadline_at: before }, null, NOW), "expired");
  }
  assertEquals(isLive("declined"), true);
  assertEquals(isLive("confirming"), true);
  assertEquals(isLive("expired"), false);
  assertEquals(isLive("cancelled"), false);
});

Deno.test("who ended it decides the state", () => {
  const ended = { ...bill, status: "cancelled" as const };
  assertEquals(billState({ ...ended, ended_by: "timer" }, null, NOW), "expired");
  assertEquals(billState({ ...ended, ended_by: "guest" }, null, NOW), "cancelled");
  assertEquals(billState({ ...ended, ended_by: "waiter" }, null, NOW), "cancelled");
  assertEquals(billState({ ...ended, left_by: "waiter" }, null, NOW), "cancelled");
  // An accepted bill keeps its status: the released attempt and ended_by say it ended.
  const acc = { ...bill, status: "accepted" as const };
  const released = { ...att, status: "released" as const, end_reason: "cancelled" as const };
  assertEquals(billState({ ...acc, ended_by: "timer" }, released, NOW), "expired");
  assertEquals(billState({ ...acc, ended_by: "waiter" }, released, NOW), "cancelled");
  // Paid wins over a late ending; a payment going through is never ended.
  assertEquals(billState({ ...acc, ended_by: "guest" }, { ...att, status: "closed" }, NOW), "paid");
  assertEquals(billState({ ...acc, deadline_at: before }, { ...att, charging_at: before }, NOW), "confirming");
});

Deno.test("both screens read one clock and the ending", () => {
  const v = guestBillView({ ...bill, status: "accepted", ended_by: "waiter" }, { ...att, status: "released", end_reason: "rejected", expires_at: before }, NOW);
  assertEquals([v.expires_at, v.deadline_at, v.ended_by, v.state], [later, later, "waiter", "cancelled"]);
  const w = staffBillView({ ...bill, took_cents: 35000, status: "cancelled", ended_by: "timer" }, null, NOW);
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
  assertEquals(otherQuiet(sent, null, "waiter", NOW), { quiet_s: 40, closes_in_s: 140 });
  // The guest polled 3 s ago: nothing to say.
  assertEquals(otherQuiet({ ...sent, guest_seen_at: at(3) }, null, "waiter", NOW), null);
  // Before Send the guest is never watched; the waiter is.
  const open = { ...sent, status: "open" as const, updated_at: at(200), waiter_seen_at: at(30) };
  assertEquals(otherQuiet(open, null, "waiter", NOW), null);
  assertEquals(otherQuiet(open, null, "guest", NOW), { quiet_s: 30, closes_in_s: 30 });
  // The waiter tapped Receive: they may walk away.
  assertEquals(otherQuiet({ ...sent, received_version: 1 }, null, "guest", NOW), null);
  // The guest tapped Pay: the guest may pocket the phone, the waiter is watched.
  const paid = { ...sent, status: "accepted" as const, waiter_seen_at: at(70) };
  assertEquals(otherQuiet(paid, att, "waiter", NOW), null);
  assertEquals(otherQuiet(paid, att, "guest", NOW), { quiet_s: 40, closes_in_s: 20 });
  // Confirming and ended tickets are never "quiet".
  assertEquals(otherQuiet(paid, { ...att, charging_at: at(2) }, "guest", NOW), null);
  assertEquals(otherQuiet({ ...sent, ended_by: "waiter" }, null, "waiter", NOW), null);
  // A 15 s gap is a slow poll, not a silent phone.
  assertEquals(otherQuiet({ ...sent, guest_seen_at: at(15) }, null, "waiter", NOW), null);
  // The 10:00 runs out before the silence would: say nothing, the clock is on screen.
  assertEquals(otherQuiet({ ...sent, deadline_at: new Date(NOW + 30_000).toISOString() }, null, "waiter", NOW), null);
});

// MESITA-5273: the cron's read of a ticket nobody polls.
Deno.test("the silent sweep ends the side whose turn it is, past its limit", () => {
  const at = (s: number) => new Date(NOW - s * 1000).toISOString();
  const sent = { ...bill, status: "sent" as const, updated_at: at(200), guest_seen_at: at(200), waiter_seen_at: at(200) };
  // Both gone 200 s after Send: the waiter's 60 s ran out first.
  assertEquals(silentSide(sent, null, NOW), "waiter");
  // The waiter tapped Receive: only the guest is watched, 180 s.
  assertEquals(silentSide({ ...sent, received_version: 1 }, null, NOW), "guest");
  assertEquals(silentSide({ ...sent, received_version: 1, updated_at: at(100), guest_seen_at: at(100) }, null, NOW), null);
  // Before Send only the waiter is watched.
  assertEquals(silentSide({ ...sent, status: "open" as const, waiter_seen_at: at(30), updated_at: at(30) }, null, NOW), null);
  // Past its clock it is the timer's.
  assertEquals(silentSide({ ...sent, deadline_at: at(1) }, null, NOW), null);
});

// MESITA-5274.
Deno.test("an orphaned ending takes its reason from the attempt", () => {
  assertEquals(orphanEnder("rejected"), "waiter");
  assertEquals(orphanEnder("expired"), "timer");
  assertEquals(orphanEnder("cancelled"), "guest");
  assertEquals(orphanEnder(null), null);
});

Deno.test("a payment past the review cap reads checking", () => {
  const acc = { ...bill, status: "accepted" as const };
  const charging = { ...att, charging_at: before };
  assertEquals(guestBillView(acc, charging, NOW).checking, false);
  assertEquals(guestBillView(acc, { ...charging, needs_review_at: before }, NOW).checking, true);
});

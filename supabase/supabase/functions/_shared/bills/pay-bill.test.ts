import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { STORED_STATUSES, ticketStatuses, VISIT_CANCEL_REASONS } from "../tickets/catalog.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { AWAY_SECONDS, BILL_POLL_SECONDS, GRACE_FLOOR_SECONDS, PAY_BILL_GRACE_DEFAULT, payBillGraceFrom, readPayBillGrace, SEEN_STAMP_SECONDS } from "../wallet/money-config.ts";
import { billDueMs, billRefusal, billState, type BillRow, billTicket, endedOf, endTicket, GONE_SECONDS, goneSeconds, GUEST_GONE_SECONDS, guestBillView, isLive, otherQuiet, quietSince, readCents, silentSide, readOpenBy, readSignInBy, staffBillView, sweepSilentBills } from "./pay-bill.ts";
import { billCodeDoor, billCodeRefusal, checkBillCode, CODE_OFF, isWaiterCode, readBillCode, waiterCodeTries } from "./pay-bill.ts";
import { mintScanToken } from "./scan-token.ts";
import { waiterCodeHash } from "../business/waiter-codes.ts";
import { LIMIT_CEILINGS } from "../admin/limits.ts";

const NOW = Date.parse("2026-11-24T12:00:00Z");
/** A grace saved on Admin › Offers as 180 s for a silent guest and 60 for a
 *  waiter (the defaults before MESITA-5823): the turn rules below are read on
 *  it. The defaults themselves, 30 and 15, are DEFAULT. */
const GRACE = payBillGraceFrom({ guest_grace_seconds: 180, waiter_grace_seconds: 60 });
const DEFAULT = PAY_BILL_GRACE_DEFAULT;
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
  assertEquals([guestBillView(bill, NOW, GRACE).attempt_id, guestBillView(bill, NOW, GRACE).tab_id], [null, null]);
  assertEquals([guestBillView(acc, NOW, GRACE).attempt_id, guestBillView(acc, NOW, GRACE).tab_id], ["b", null]);
  const paid = guestBillView({ ...acc, status: "paid", paid_at: before }, NOW, GRACE);
  assertEquals([paid.attempt_id, paid.tab_id, paid.state], ["b", "b", "paid"]);
});

Deno.test("the waiter reads what to collect once the bill is sent, never the cashback", () => {
  const o = staffBillView({ ...bill, status: "open" }, NOW, GRACE);
  assertEquals([o.credit_cents, o.outside_cents], [0, null]);
  const v = staffBillView(bill, NOW, GRACE);
  assertEquals([v.credit_cents, v.outside_cents], [20000, 35000]);
  assertEquals("cashback_cents" in v, false);
  const a = staffBillView(acc, NOW, GRACE);
  assertEquals([a.credit_cents, a.outside_cents], [20000, 35000]);
});

Deno.test("the waiter is ready only on the version on screen", () => {
  assertEquals(staffBillView({ ...bill, received_version: 1 }, NOW, GRACE).waiter_ready, true);
  assertEquals(staffBillView({ ...bill, version: 2, received_version: 1 }, NOW, GRACE).waiter_ready, false);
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
  const v = guestBillView({ ...acc, status: "cancelled", ended_by: "waiter", end_reason: "rejected" }, NOW, GRACE);
  assertEquals([v.expires_at, v.deadline_at, v.ended_by, v.state], [later, later, "waiter", "cancelled"]);
  const w = staffBillView({ ...bill, took_cents: 35000, status: "cancelled", ended_by: "timer" }, NOW, GRACE);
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
  assertEquals(goneSeconds("waiter", GRACE), 180); // the waiter's poll judges the guest
  assertEquals(goneSeconds("guest", GRACE), 60); // the guest's poll judges the waiter
});

Deno.test("the other phone is quiet only on its turn, counted from Send", () => {
  const at = (s: number) => new Date(NOW - s * 1000).toISOString();
  // Sent 40 s ago; the guest last polled 5 minutes ago (phone locked while the waiter typed).
  const sent = { ...bill, status: "sent" as const, updated_at: at(40), guest_seen_at: at(300), waiter_seen_at: at(1) };
  assertEquals(otherQuiet(sent, "waiter", NOW, GRACE), { quiet_s: 40, closes_in_s: 140 });
  // The guest polled 3 s ago: nothing to say.
  assertEquals(otherQuiet({ ...sent, guest_seen_at: at(3) }, "waiter", NOW, GRACE), null);
  // Before Send the guest is never watched; the waiter is.
  const open = { ...sent, status: "open" as const, updated_at: at(200), waiter_seen_at: at(30) };
  assertEquals(otherQuiet(open, "waiter", NOW, GRACE), null);
  assertEquals(otherQuiet(open, "guest", NOW, GRACE), { quiet_s: 30, closes_in_s: 30 });
  // The waiter tapped Receive: they may walk away.
  assertEquals(otherQuiet({ ...sent, received_version: 1 }, "guest", NOW, GRACE), null);
  // The guest tapped Pay: the guest may pocket the phone, the waiter is watched.
  const paid = { ...sent, status: "accepted" as const, waiter_seen_at: at(70) };
  assertEquals(otherQuiet(paid, "waiter", NOW, GRACE), null);
  assertEquals(otherQuiet(paid, "guest", NOW, GRACE), { quiet_s: 40, closes_in_s: 20 });
  // Confirming and ended tickets are never "quiet".
  assertEquals(otherQuiet({ ...paid, charging_at: at(2) }, "guest", NOW, GRACE), null);
  assertEquals(otherQuiet({ ...sent, ended_by: "waiter" }, "waiter", NOW, GRACE), null);
  // A 15 s gap is a slow poll, not a silent phone.
  assertEquals(otherQuiet({ ...sent, guest_seen_at: at(15) }, "waiter", NOW, GRACE), null);
  // The 10:00 runs out before the silence would: say nothing, the clock is on screen.
  assertEquals(otherQuiet({ ...sent, deadline_at: new Date(NOW + 30_000).toISOString() }, "waiter", NOW, GRACE), null);
});

// MESITA-5273: the cron's read of a ticket nobody polls.
Deno.test("the silent sweep ends the side whose turn it is, past its limit", () => {
  const at = (s: number) => new Date(NOW - s * 1000).toISOString();
  const sent = { ...bill, status: "sent" as const, updated_at: at(200), guest_seen_at: at(200), waiter_seen_at: at(200) };
  // Both gone 200 s after Send: the waiter's 60 s ran out first.
  assertEquals(silentSide(sent, NOW, GRACE), "waiter");
  // The waiter tapped Receive: only the guest is watched, 180 s.
  assertEquals(silentSide({ ...sent, received_version: 1 }, NOW, GRACE), "guest");
  assertEquals(silentSide({ ...sent, received_version: 1, updated_at: at(100), guest_seen_at: at(100) }, NOW, GRACE), null);
  // Before Send only the waiter is watched.
  assertEquals(silentSide({ ...sent, status: "open" as const, waiter_seen_at: at(30), updated_at: at(30) }, NOW, GRACE), null);
  // Past its clock it is the timer's.
  assertEquals(silentSide({ ...sent, deadline_at: at(1) }, NOW, GRACE), null);
});

// ── MESITA-5715: the grace saved on Admin › Offers is the one obeyed ─────────
// Data loss: a number read wrong ends a live ticket early, the guest's hold
// freed and the waiter's bill gone.

Deno.test("MESITA-5823: with nothing stored the grace is 30 for the guest and 15 for the waiter", async () => {
  assertEquals([GUEST_GONE_SECONDS, GONE_SECONDS], [30, 15]);
  assertEquals(DEFAULT, { guest_seconds: 30, waiter_seconds: 15 });
  for (const stored of [null, undefined, {}, "x", [], { sending_live: true }]) {
    assertEquals(payBillGraceFrom(stored), { guest_seconds: 30, waiter_seconds: 15 });
  }
  // The row read from app_config, and a read that fails: both the defaults.
  assertEquals(await readPayBillGrace(sweepAdmin({ money: null }).admin), { guest_seconds: 30, waiter_seconds: 15 });
  assertEquals(await readPayBillGrace(sweepAdmin({ money: { guest_grace_seconds: 90 }, configError: "down" }).admin), { guest_seconds: 30, waiter_seconds: 15 });
  // A value already saved is kept: the old 180 and 60 among them.
  assertEquals(await readPayBillGrace(sweepAdmin({ money: { guest_grace_seconds: 180, waiter_grace_seconds: 60 } }).admin), { guest_seconds: 180, waiter_seconds: 60 });
});

Deno.test("MESITA-5715: a stored grace is read; below the floor it is the floor; malformed or over the ceiling is the default", () => {
  assertEquals(payBillGraceFrom({ guest_grace_seconds: 90, waiter_grace_seconds: 45 }), { guest_seconds: 90, waiter_seconds: 45 });
  // One key saved: the other keeps its default.
  assertEquals(payBillGraceFrom({ waiter_grace_seconds: 45 }), { guest_seconds: 30, waiter_seconds: 45 });
  assertEquals(GRACE_FLOOR_SECONDS, 15);
  // 1 to 14: a save refuses these now, a blob may still hold one. Never obeyed as written.
  for (const low of [1, 5, 14]) {
    assertEquals(payBillGraceFrom({ guest_grace_seconds: low, waiter_grace_seconds: low }), { guest_seconds: 15, waiter_seconds: 15 });
  }
  assertEquals(payBillGraceFrom({ guest_grace_seconds: 15, waiter_grace_seconds: 600 }), { guest_seconds: 15, waiter_seconds: 600 });
  for (const bad of [0, -3, 601, 90.5, "90", null, true, NaN, Infinity]) {
    assertEquals(payBillGraceFrom({ guest_grace_seconds: bad, waiter_grace_seconds: bad }), { guest_seconds: 30, waiter_seconds: 15 }, `read ${String(bad)}`);
  }
});

Deno.test("MESITA-5715: the poll's limit and the Closes-in line count down to the stored grace", () => {
  const at = (s: number) => new Date(NOW - s * 1000).toISOString();
  const grace = payBillGraceFrom({ guest_grace_seconds: 90, waiter_grace_seconds: 45 });
  // What seeBill hands pay_bill_seen as p_gone_seconds.
  assertEquals([goneSeconds("waiter", grace), goneSeconds("guest", grace)], [90, 45]);
  const sent = { ...bill, status: "sent" as const, updated_at: at(40), guest_seen_at: at(40), waiter_seen_at: at(40) };
  // The waiter's screen counts the guest down to 90, the guest's the waiter to 45.
  assertEquals(staffBillView(sent, NOW, grace).other_quiet, { quiet_s: 40, closes_in_s: 50 });
  assertEquals(guestBillView(sent, NOW, grace).other_quiet, { quiet_s: 40, closes_in_s: 5 });
  // The same bill on 180 and 60.
  assertEquals(staffBillView(sent, NOW, GRACE).other_quiet, { quiet_s: 40, closes_in_s: 140 });
  assertEquals(guestBillView(sent, NOW, GRACE).other_quiet, { quiet_s: 40, closes_in_s: 20 });
  // With nothing stored both are past their grace: closes now.
  assertEquals(staffBillView(sent, NOW, DEFAULT).other_quiet, { quiet_s: 40, closes_in_s: 0 });
  assertEquals(guestBillView(sent, NOW, DEFAULT).other_quiet, { quiet_s: 40, closes_in_s: 0 });
});

/** The database the silent sweep touches: app_config's money blob, the live
 *  pay_bills (the `updated_at` cut applied as the query sends it), and
 *  pay_bill_end, which records the bills it was asked to end. */
function sweepAdmin(o: { money: unknown; bills?: BillRow[]; configError?: string }) {
  const ended: Array<{ id: string; by: string }> = [];
  const cuts: string[] = [];
  const chain = (table: string) => {
    let cut: string | null = null;
    const answer = () => {
      if (table === "app_config") return o.configError ? { data: null, error: { message: o.configError } } : { data: { money_config: o.money }, error: null };
      if (table === "pay_bills") return { data: (o.bills ?? []).filter((b) => cut === null || b.updated_at <= cut), error: null };
      return { data: [], error: null };
    };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "is", "gt", "order", "limit", "insert"]) q[m] = () => q;
    q.lte = (col: string, v: string) => {
      if (table === "pay_bills" && col === "updated_at") { cut = v; cuts.push(v); }
      return q;
    };
    q.maybeSingle = () => Promise.resolve(answer());
    q.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(answer()).then(ok, no);
    return q;
  };
  const admin = {
    from: chain,
    rpc: (fn: string, args: Record<string, unknown>) => {
      if (fn !== "pay_bill_end") throw new Error(`unexpected rpc ${fn}`);
      ended.push({ id: String(args.p_bill_id), by: String(args.p_by) });
      return Promise.resolve({ data: { ok: true, outcome: "ended", left_by: String(args.p_by).split(":")[1] ?? null }, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, ended, cuts };
}

/** A sent bill the waiter already tapped Receive on, so only the guest is
 *  watched, and the guest last polled `s` seconds ago. Nobody polls now. */
function guestSilentFor(id: string, s: number): BillRow {
  const t = new Date(NOW - s * 1000).toISOString();
  return { ...bill, id, received_version: 1, updated_at: t, guest_seen_at: t, waiter_seen_at: t };
}

Deno.test("MESITA-5715: with guest_grace_seconds 90 stored, the sweep ends a guest silent 100 s and not one silent 80 s", async () => {
  const quiet = silenceLogs();
  try {
    const bills = [guestSilentFor("silent-100", 100), guestSilentFor("silent-80", 80)];
    const db = sweepAdmin({ money: { guest_grace_seconds: 90 }, bills });
    assertEquals(await sweepSilentBills(db.admin, false, NOW), { ended: 1, failed: 0 });
    assertEquals(db.ended, [{ id: "silent-100", by: "left:guest" }]);
    // The read's cut is the shorter grace (the waiter's default 15), not a constant.
    assertEquals(db.cuts, [new Date(NOW - 15_000).toISOString()]);

    // Saved 180: neither is ended; one silent 190 s is.
    const long = sweepAdmin({ money: { guest_grace_seconds: 180, waiter_grace_seconds: 60 }, bills: [...bills, guestSilentFor("silent-190", 190)] });
    assertEquals(await sweepSilentBills(long.admin, false, NOW), { ended: 1, failed: 0 });
    assertEquals(long.ended, [{ id: "silent-190", by: "left:guest" }]);

    // A stored 5 is read as the floor, 15: a guest silent 10 s keeps the ticket,
    // and the cut reads no bill younger than 15 s.
    const low = sweepAdmin({ money: { guest_grace_seconds: 5, waiter_grace_seconds: 5 }, bills: [guestSilentFor("silent-10", 10), guestSilentFor("silent-20", 20)] });
    assertEquals(await sweepSilentBills(low.admin, false, NOW), { ended: 1, failed: 0 });
    assertEquals(low.ended, [{ id: "silent-20", by: "left:guest" }]);
    assertEquals(low.cuts, [new Date(NOW - 15_000).toISOString()]);

    // The config cannot be read: the defaults, so a guest silent 29 s stays and
    // one silent 30 s is ended.
    const down = sweepAdmin({ money: { guest_grace_seconds: 90 }, bills: [guestSilentFor("silent-29", 29), guestSilentFor("silent-30", 30)], configError: "down" });
    assertEquals(await sweepSilentBills(down.admin, false, NOW), { ended: 1, failed: 0 });
    assertEquals(down.ended, [{ id: "silent-30", by: "left:guest" }]);
  } finally {
    quiet.restore();
  }
});

// ── MESITA-5823: 30 s for a quiet guest, 15 for a quiet waiter, the server's call ──
// Data loss: an unwanted cancel frees the guest's hold and drops the waiter's
// bill. The boundaries are pinned to the second, on the sweep's own reader.

/** A sent bill whose waiter already tapped Receive (only the guest watched),
 *  or a sent bill the guest last read `g` s ago and the waiter `w` s ago. */
function quietFor(o: { guest: number; waiter: number; received?: boolean; status?: BillRow["status"]; charging?: boolean }): BillRow {
  const at = (s: number) => new Date(NOW - s * 1000).toISOString();
  return {
    ...(o.status === "accepted" ? acc : bill),
    status: o.status ?? "sent",
    received_version: o.received ? 1 : null,
    updated_at: at(Math.max(o.guest, o.waiter)),
    guest_seen_at: at(o.guest),
    waiter_seen_at: at(o.waiter),
    ...(o.charging ? { charging_at: at(1) } : {}),
  } as BillRow;
}

Deno.test("MESITA-5823: with nothing saved, a guest quiet 30 s is gone and 29 s is not", () => {
  // The waiter tapped Receive: only the guest is watched.
  assertEquals(silentSide(quietFor({ guest: 29, waiter: 1, received: true }), NOW, DEFAULT), null);
  assertEquals(silentSide(quietFor({ guest: 30, waiter: 1, received: true }), NOW, DEFAULT), "guest");
  // What the waiter's read hands pay_bill_seen for the guest.
  assertEquals(goneSeconds("waiter", DEFAULT), 30);
});

Deno.test("MESITA-5823: with nothing saved, a waiter quiet 15 s is gone and 14 s is not", () => {
  // The guest tapped Pay (accepted, nothing charging yet): only the waiter is watched.
  assertEquals(silentSide(quietFor({ guest: 1, waiter: 14, status: "accepted" }), NOW, DEFAULT), null);
  assertEquals(silentSide(quietFor({ guest: 1, waiter: 15, status: "accepted" }), NOW, DEFAULT), "waiter");
  // Sent, both watched: the waiter's 15 runs out before the guest's 30.
  assertEquals(silentSide(quietFor({ guest: 14, waiter: 14 }), NOW, DEFAULT), null);
  assertEquals(silentSide(quietFor({ guest: 15, waiter: 15 }), NOW, DEFAULT), "waiter");
  // What the guest's read hands pay_bill_seen for the waiter.
  assertEquals(goneSeconds("guest", DEFAULT), 15);
  // The line under the shown threshold (20 s) is answered once the grace is out,
  // so the screens and the sweep agree on 15, not 20.
  assertEquals(otherQuiet(quietFor({ guest: 1, waiter: 15, status: "accepted" }), "guest", NOW, DEFAULT), { quiet_s: 15, closes_in_s: 0 });
  assertEquals(otherQuiet(quietFor({ guest: 1, waiter: 14, status: "accepted" }), "guest", NOW, DEFAULT), null);
});

// ── MESITA-5940: a locked phone does not end a checkout; a quiet side ends on time ──
// Data loss: an unwanted cancel frees the guest's hold and drops the waiter's bill.

const inS = (s: number) => new Date(NOW + s * 1000).toISOString();
const agoS = (s: number) => new Date(NOW - s * 1000).toISOString();

Deno.test("MESITA-5940: a waiter who locked the phone 20 s ago during a sent bill is still there", () => {
  // Locked at -20 s: the away read stamped seen and an allowance to -20 + 45 = +25 s.
  const locked = { ...quietFor({ guest: 1, waiter: 20 }), waiter_away_until: inS(AWAY_SECONDS - 20) };
  assertEquals(silentSide(locked, NOW, DEFAULT), null);
  assertEquals(otherQuiet(locked, "guest", NOW, DEFAULT), null);
  // Without the away read the same 20 s is past the waiter's 15.
  assertEquals(silentSide(quietFor({ guest: 1, waiter: 20 }), NOW, DEFAULT), "waiter");
});

Deno.test("MESITA-5940: a locked side ends at its allowance plus its grace, to the second", () => {
  // The waiter: away 45 s, then 15 s of grace = 60 s after the lock.
  const waiter = (since: number) => ({ ...quietFor({ guest: 1, waiter: since, status: "accepted" }), waiter_away_until: agoS(since - AWAY_SECONDS) });
  assertEquals(silentSide(waiter(AWAY_SECONDS + 14), NOW, DEFAULT), null);
  assertEquals(silentSide(waiter(AWAY_SECONDS + 15), NOW, DEFAULT), "waiter");
  // The guest: 45 + 30 = 75 s.
  const guest = (since: number) => ({ ...quietFor({ guest: since, waiter: 1, received: true }), guest_away_until: agoS(since - AWAY_SECONDS) });
  assertEquals(silentSide(guest(AWAY_SECONDS + 29), NOW, DEFAULT), null);
  assertEquals(silentSide(guest(AWAY_SECONDS + 30), NOW, DEFAULT), "guest");
});

Deno.test("MESITA-5940: an allowance never shortens a silence, and a side not watched is never due", () => {
  // An old allowance (ran out before the last read) changes nothing.
  const old = { ...quietFor({ guest: 1, waiter: 14 }), waiter_away_until: agoS(100) };
  assertEquals(quietSince(old, "guest"), NOW - 14_000);
  // Before Send only the waiter is watched: an away guest is never due.
  const open = { ...bill, status: "open" as const, updated_at: agoS(5), waiter_seen_at: agoS(5), guest_away_until: agoS(1000) };
  assertEquals(quietSince(open, "waiter"), null);
});

Deno.test("MESITA-5940: billDueMs is the first moment silentSide answers, or the clock", () => {
  const sent = { ...quietFor({ guest: 3, waiter: 2 }), deadline_at: inS(400) };
  // Both watched: the waiter (15 s grace) from -2 s is due at +13 s; the guest at +27.
  const due = billDueMs(sent, DEFAULT)!;
  assertEquals(due, NOW + 13_000);
  assertEquals(silentSide(sent, due - 1, DEFAULT), null);
  assertEquals(silentSide(sent, due, DEFAULT), "waiter");
  // A locked waiter (excused to +40 s, due +55 s): the guest's +27 s comes first;
  // with the guest locked too (to +40 s, due +70 s), the waiter's +55 s.
  assertEquals(billDueMs({ ...sent, waiter_away_until: inS(40) }, DEFAULT), NOW + 27_000);
  assertEquals(billDueMs({ ...sent, waiter_away_until: inS(40), guest_away_until: inS(40) }, DEFAULT), NOW + 55_000);
  // The clock comes first when it is sooner.
  assertEquals(billDueMs({ ...sent, deadline_at: inS(5) }, DEFAULT), NOW + 5_000);
  // MONEY: a payment going through, a paid or an ended bill is never due.
  assertEquals(billDueMs({ ...sent, status: "accepted", charging_at: agoS(1) }, DEFAULT), null);
  assertEquals(billDueMs({ ...sent, status: "paid" }, DEFAULT), null);
  assertEquals(billDueMs({ ...sent, ended_by: "waiter" }, DEFAULT), null);
});

Deno.test("MESITA-5823: one missed heartbeat cancels nothing", () => {
  // A stamp up to the 5 s throttle old, plus one 5 s heartbeat missed: 10 s.
  const gap = SEEN_STAMP_SECONDS + BILL_POLL_SECONDS;
  assertEquals(gap, 10);
  for (const b of [quietFor({ guest: gap, waiter: gap }), quietFor({ guest: gap, waiter: 1, received: true }), quietFor({ guest: 1, waiter: gap, status: "accepted" })]) {
    assertEquals(silentSide(b, NOW, DEFAULT), null);
  }
});

Deno.test("MESITA-5823: a bill charging or paid is never ended by quiet, however long", () => {
  const charging = quietFor({ guest: 600, waiter: 600, status: "accepted", charging: true });
  assertEquals(silentSide(charging, NOW, DEFAULT), null);
  const paid: BillRow = { ...charging, status: "paid", paid_at: before };
  assertEquals(silentSide(paid, NOW, DEFAULT), null);
  assertEquals(silentSide({ ...quietFor({ guest: 600, waiter: 600 }), status: "paid" }, NOW, DEFAULT), null);
});

Deno.test("MESITA-5823: the sweep ends a guest quiet 30 s as guest_disconnected and keeps one quiet 29 s", async () => {
  const quiet = silenceLogs();
  try {
    const db = sweepAdmin({ money: null, bills: [guestSilentFor("quiet-29", 29), guestSilentFor("quiet-30", 30)] });
    assertEquals(await sweepSilentBills(db.admin, false, NOW), { ended: 1, failed: 0 });
    assertEquals(db.ended, [{ id: "quiet-30", by: "left:guest" }]);
    // left:guest is stored as left_by guest, read back as guest_disconnected.
    assertEquals(billTicket({ ...bill, status: "cancelled", left_by: "guest" }, NOW).cancel_reason, "guest_disconnected");
    assertEquals(billTicket({ ...bill, status: "cancelled", left_by: "waiter" }, NOW).cancel_reason, "waiter_disconnected");
  } finally {
    quiet.restore();
  }
});

/** endTicket logs each ending and a failed config read logs one line. */
function silenceLogs() {
  const { log, error } = console;
  console.log = () => {};
  console.error = () => {};
  return { restore: () => { console.log = log; console.error = error; } };
}

Deno.test("a payment past the review cap reads checking", () => {
  const charging = { ...acc, charging_at: before };
  assertEquals(guestBillView(charging, NOW, GRACE).checking, false);
  assertEquals(guestBillView({ ...charging, needs_review_at: before }, NOW, GRACE).checking, true);
});

// ── MESITA-5543: every bill read carries the catalog status and the cancel reason ──

Deno.test("MESITA-5543: a bill reads one catalog status, from billState()", () => {
  const t = (b: Partial<BillRow>, base: BillRow = bill) => billTicket({ ...base, ...b }, NOW);
  // The handshake's steps are one In progress, a payment going through too.
  for (const status of ["open", "sent", "declined"] as const) assertEquals(t({ status }), { ticket_status: "in_progress", cancel_reason: null });
  assertEquals(t({}, acc), { ticket_status: "in_progress", cancel_reason: null });
  assertEquals(t({ deadline_at: before, charging_at: before }, acc), { ticket_status: "in_progress", cancel_reason: null });
  // Paid is Completed, whatever else the row says.
  assertEquals(t({ status: "paid", paid_at: before, ended_by: "guest" }, acc), { ticket_status: "completed", cancel_reason: null });
  // Past its clock it is Cancelled before any sweep writes it, as `state` says expired.
  assertEquals(t({ deadline_at: before }), { ticket_status: "cancelled", cancel_reason: "timed_out" });
  assertEquals(t({ deadline_at: before }, acc), { ticket_status: "cancelled", cancel_reason: "timed_out" });
});

Deno.test("MESITA-5543: a cancelled bill carries the reason the server already holds", () => {
  const ended = { ...bill, status: "cancelled" as const };
  const reason = (b: Partial<BillRow>, base: BillRow = ended) => billTicket({ ...base, ...b }, NOW).cancel_reason;
  assertEquals(reason({ not_mine: true, ended_by: "guest" }), "not_my_bill");
  assertEquals(reason({ ended_by: "guest" }), "guest_cancelled");
  assertEquals(reason({ ended_by: "waiter" }), "waiter_cancelled");
  assertEquals(reason({ ended_by: "timer" }), "timed_out");
  assertEquals(reason({ status: "expired", end_reason: "expired" }, acc), "timed_out");
  assertEquals(reason({ left_by: "guest" }), "guest_disconnected");
  assertEquals(reason({ left_by: "waiter" }), "waiter_disconnected");
  // No record of who ended it (a payment that failed at the waiter's Confirm).
  assertEquals(reason({ end_reason: "declined" }), "closed");
  // An accepted bill mid-ending is Cancelled already.
  assertEquals(billTicket({ ...acc, ending_at: before }, NOW), { ticket_status: "cancelled", cancel_reason: "closed" });
  // MESITA-5702: the reason the bill stored wins over who ended it.
  assertEquals(reason({ ended_by: "waiter", cancel_reason: "wrong_amount" }), "wrong_amount");
  assertEquals(reason({ status: "expired", ended_by: "waiter", cancel_reason: "wrong_code_limit" }), "wrong_code_limit");
  assertEquals(reason({ ended_by: "waiter", cancel_reason: null }), "waiter_cancelled");
});

Deno.test("MESITA-5702: endTicket sends the reason and note only when set", async () => {
  const sent: Record<string, unknown>[] = [];
  const admin = {
    rpc: (_fn: string, args: Record<string, unknown>) => {
      sent.push(args);
      return Promise.resolve({ data: { ok: true, outcome: "already", ended_by: "guest", left_by: null }, error: null });
    },
  } as unknown as SupabaseClient;
  await endTicket(admin, bill, "guest");
  await endTicket(admin, bill, "guest", {}, { reason: "guest_asked", note: "Paying at the bar" });
  assertEquals(["p_reason" in sent[0], "p_note" in sent[0]], [false, false]);
  assertEquals([sent[1].p_reason, sent[1].p_note], ["guest_asked", "Paying at the bar"]);
});

Deno.test("MESITA-5543: every stored status and ending reads a catalog key; only Cancelled carries a reason", () => {
  const keys = ticketStatuses("visit").map((s) => s.key);
  const reasons = Object.keys(VISIT_CANCEL_REASONS);
  let seen = 0;
  for (const status of STORED_STATUSES.visit) {
    for (const deadline_at of [later, before]) {
      for (const ended_by of [null, "guest", "waiter", "timer"] as const) {
        for (const left_by of [null, "guest", "waiter"] as const) {
          for (const not_mine of [false, true]) {
            for (const charging_at of [null, before]) {
              for (const ending_at of [null, before]) {
                const t = billTicket({ ...acc, status, deadline_at, ended_by, left_by, not_mine, charging_at, ending_at }, NOW);
                assertEquals(keys.includes(t.ticket_status), true);
                assertEquals(t.cancel_reason !== null, t.ticket_status === "cancelled");
                if (t.cancel_reason) assertEquals(reasons.includes(t.cancel_reason), true);
                seen++;
              }
            }
          }
        }
      }
    }
  }
  assertEquals(seen, 7 * 2 * 4 * 3 * 2 * 2 * 2);
});

Deno.test("MESITA-5543: both screens' reads carry the two fields, and `state` is unchanged", () => {
  const rows: BillRow[] = [
    bill,
    acc,
    { ...acc, charging_at: before },
    { ...acc, status: "paid", paid_at: before },
    { ...bill, deadline_at: before },
    { ...bill, status: "cancelled", ended_by: "waiter" },
    { ...bill, status: "cancelled", ended_by: "timer" },
    { ...bill, status: "cancelled", not_mine: true, ended_by: "guest" },
  ];
  for (const row of rows) {
    for (const v of [guestBillView(row, NOW, GRACE), staffBillView(row, NOW, GRACE)]) {
      assertEquals(v.state, billState(row, NOW));
      assertEquals({ ticket_status: v.ticket_status, cancel_reason: v.cancel_reason }, billTicket(row, NOW));
    }
  }
  const g = guestBillView({ ...bill, status: "cancelled", not_mine: true, ended_by: "guest" }, NOW, GRACE);
  assertEquals([g.state, g.ticket_status, g.cancel_reason], ["cancelled", "cancelled", "not_my_bill"]);
  const w = staffBillView({ ...bill, status: "cancelled", ended_by: "timer" }, NOW, GRACE);
  assertEquals([w.state, w.ticket_status, w.cancel_reason], ["expired", "cancelled", "timed_out"]);
});

// ── MESITA-5613: one status catalog, used by every surface ──

/** Every non-test .ts file under `dir`, as a path from `root`. */
async function sourceFiles(dir: URL, root: URL = dir): Promise<string[]> {
  const out: string[] = [];
  for await (const f of Deno.readDir(dir)) {
    if (f.isDirectory) {
      if (f.name !== "node_modules") out.push(...await sourceFiles(new URL(`${f.name}/`, dir), root));
    } else if (f.isFile && f.name.endsWith(".ts") && !f.name.endsWith(".test.ts")) {
      out.push(new URL(f.name, dir).pathname.slice(root.pathname.length));
    }
  }
  return out;
}

Deno.test("MESITA-5543: the catalog's visit mappers are called in pay-bill.ts and nowhere else in the functions", async () => {
  // All of supabase/supabase/functions, every folder deep (MESITA-5613): an
  // index.ts or another _shared module mapping a bill itself is a second rule.
  const root = new URL("../../", import.meta.url);
  const files = await sourceFiles(root);
  assertEquals(files.includes("_shared/bills/pay-bill.ts"), true);
  assertEquals(files.some((f) => !f.startsWith("_shared/") && f.endsWith("/index.ts")), true);
  const callers: string[] = [];
  for (const f of files) {
    const code = await Deno.readTextFile(new URL(f, root));
    if (/visitTicketStatus|visitCancelReason/.test(code)) callers.push(f);
  }
  // The catalog defines them; pay-bill.ts is the one caller.
  assertEquals(callers.sort(), ["_shared/bills/pay-bill.ts", "_shared/tickets/catalog.ts"]);
});

// The Monitor's Visits list is built in SQL (place_visit_rows and the lateral
// in place_monitor_list), a second copy of billState(). pgTAP
// (tests/database/monitor_bill_status.test.sql) pins what the SQL says for one
// bill per line; this reads those same lines, builds the same bill and
// refuses an answer billTicket() does not give.
type MonitorPin = {
  status: BillRow["status"];
  charging: boolean;
  ended_by: BillRow["ended_by"];
  left_by: BillRow["left_by"];
  not_mine: boolean;
  /** MESITA-5702: the stored pay_bills.cancel_reason, when the line gives one. */
  cancel_reason: string | null;
  want: string;
  line: string;
};

async function monitorPins(): Promise<MonitorPin[]> {
  const sql = await Deno.readTextFile(new URL("../../../tests/database/monitor_bill_status.test.sql", import.meta.url));
  const pins: MonitorPin[] = [];
  const word = (s: string) => (s === "null" ? null : s.slice(1, -1));
  for (const line of sql.split("\n")) {
    if (!line.startsWith("select is(pg_temp.monitor_visit(")) continue;
    const m = /^select is\(pg_temp\.monitor_visit\('(\w+)', (true|false), ('\w+'|null), ('\w+'|null), (true|false)(?:, ('\w+'|null))?\), '([\w/ ]+)', '/.exec(line);
    if (!m) throw new Error(`a pin line this test cannot read: ${line}`);
    pins.push({
      status: m[1] as BillRow["status"],
      charging: m[2] === "true",
      ended_by: word(m[3]) as BillRow["ended_by"],
      left_by: word(m[4]) as BillRow["left_by"],
      not_mine: m[5] === "true",
      cancel_reason: m[6] ? word(m[6]) : null,
      want: m[7],
      line,
    });
  }
  return pins;
}

Deno.test("MESITA-5613: the Monitor's SQL says for each bill what billState() says", async () => {
  const pins = await monitorPins();
  assertEquals(pins.length > 0, true, "no pin lines found in monitor_bill_status.test.sql");
  for (const p of pins) {
    const paid = p.status === "paid";
    const row: BillRow = {
      ...(p.status === "accepted" || paid ? acc : bill),
      status: p.status,
      charging_at: p.charging ? before : null,
      paid_at: paid ? before : null,
      ended_by: p.ended_by,
      left_by: p.left_by,
      not_mine: p.not_mine,
      cancel_reason: p.cancel_reason,
    };
    const read = (deadline_at: string) => {
      const t = billTicket({ ...row, deadline_at }, NOW);
      return `${t.ticket_status}/${t.cancel_reason ?? "none"}`;
    };
    if (p.want === "not listed") {
      // The Monitor lists a bill once it is paid or over: one it leaves out is still running.
      assertEquals(read(later), "in_progress/none", `the Monitor leaves out a bill the reads do not call In progress: ${p.line}`);
      continue;
    }
    // A listed bill reads the same on either side of its clock: the SQL has no clock.
    for (const deadline_at of [later, before]) {
      assertEquals(p.want, read(deadline_at), `pgTAP pins the Monitor to an answer billState() does not give: ${p.line}`);
    }
  }
});

Deno.test("MESITA-5613: the pins cover every stored status, every ending and every answer", async () => {
  const pins = await monitorPins();
  const listed = pins.filter((p) => p.want !== "not listed");
  const sorted = (xs: Iterable<string>) => [...new Set(xs)].sort();
  assertEquals(sorted(pins.map((p) => p.status)), [...STORED_STATUSES.visit].sort());
  // The branches of the SQL copy: paid, accepted and ended, ended before Pay.
  // A payment going through is never ended: the table refuses that row
  // (MESITA-5632, pay_bills_charging_not_ended), so the Monitor never lists one.
  const accepted = listed.filter((p) => p.status === "accepted");
  assertEquals(accepted.some((p) => p.charging), false);
  assertEquals(pins.some((p) => p.status === "accepted" && p.charging && p.want === "not listed"), true);
  for (const group of [accepted.filter((p) => !p.charging), listed.filter((p) => p.status !== "accepted" && p.status !== "paid")]) {
    assertEquals(sorted(group.flatMap((p) => (p.ended_by ? [p.ended_by] : []))), ["guest", "timer", "waiter"]);
    assertEquals(sorted(group.flatMap((p) => (p.left_by ? [p.left_by] : []))), ["guest", "waiter"]);
  }
  // In progress is the bill the Monitor leaves out; a listed one is Completed or Cancelled.
  assertEquals(
    sorted(pins.map((p) => (p.want === "not listed" ? "in_progress" : p.want.split("/")[0]))),
    ticketStatuses("visit").map((s) => s.key).sort(),
  );
  assertEquals(listed.some((p) => p.want.startsWith("in_progress")), false);
  assertEquals(
    sorted(listed.map((p) => p.want.split("/")[1]).filter((r) => r !== "none")),
    Object.keys(VISIT_CANCEL_REASONS).sort(),
  );
});

Deno.test("checkout_limit: the waiter is told the guest can't start another checkout, with when a slot frees (MESITA-5762)", () => {
  const r = billRefusal({ ok: false, code: "checkout_limit", retry_at: "2026-11-24T13:00:00Z" });
  assertEquals(r.status, 429);
  assertEquals(r.body, {
    ok: false,
    code: "checkout_limit",
    retry_at: "2026-11-24T13:00:00Z",
    error: "This guest can't start another checkout right now. Try again later.",
  });
});

// ── MESITA-5773: the waiter's code ──────────────────────────────────────────

const KEY = "test-service-key";
const PLACE = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const BILL_ID = "33333333-3333-4333-8333-333333333333";

type Code = { id: string; place_id: string; name: string; hash: string; disabled: boolean };
type LimitRow = { max: number; enabled: boolean } | null | "error";

/** The database the code doors touch, in memory: the flag blob, the limit's
 *  row, the place's codes, one bill, and waiter_code_check / pay_bill_end
 *  as the migrations write them (MESITA-5710, MESITA-5702). Records every
 *  rpc, every hit and every console line. */
async function codeDb(o: {
  /** waiter_codes; "error" is a failed app_config read. */
  flag: boolean | "error";
  limit?: LimitRow;
  codes?: Array<{ name: string; digits: string; place?: string; disabled?: boolean }>;
  bill?: Partial<BillRow> & { code_tries?: number };
  endFails?: boolean;
  /** place_scan_epochs.epoch of PLACE; absent = no row (epoch 0). */
  epoch?: number;
}) {
  const codes: Code[] = [];
  for (const [i, c] of (o.codes ?? []).entries()) {
    const place = c.place ?? PLACE;
    codes.push({ id: `c${i}`, place_id: place, name: c.name, hash: await waiterCodeHash(KEY, place, c.digits), disabled: c.disabled ?? false });
  }
  const row = { ...bill, id: BILL_ID, place_id: PLACE, consumer_id: "c", waiter_code_id: null as string | null, code_tries: 0, cancel_reason: null as string | null, ...o.bill };
  const rpcs: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const hits: Array<Record<string, unknown>> = [];
  const lines: string[] = [];
  const reads: string[] = [];
  const published: Array<{ topic: string; payload: unknown }> = [];
  const chain = (table: string) => {
    reads.push(table);
    const filters: Record<string, unknown> = {};
    const answer = () => {
      if (table === "app_config") {
        if (o.flag === "error") return { data: null, error: { message: "app_config down" } };
        return { data: { feature_flags: { waiter_codes: o.flag, realtime: true } }, error: null };
      }
      if (table === "app_limits") {
        if (o.limit === "error") return { data: null, error: { message: "down" } };
        return { data: o.limit === undefined ? { max: 5, enabled: true } : o.limit, error: null };
      }
      if (table === "place_scan_epochs") return { data: o.epoch === undefined ? null : { epoch: o.epoch }, error: null };
      if (table === "pay_bills") return { data: filters.id === row.id ? { ...row } : null, error: null };
      if (table === "place_waiter_codes") {
        if (filters.id) {
          const c = codes.find((x) => x.id === filters.id);
          return { data: c ? { name: c.name } : null, error: null };
        }
        return { data: codes.filter((c) => c.place_id === filters.place_id && !c.disabled).map((c) => ({ id: c.id })), error: null };
      }
      return { data: [], error: null };
    };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "in", "gt", "gte", "lte", "order", "limit"]) q[m] = () => q;
    q.eq = (col: string, v: unknown) => {
      filters[col] = v;
      return q;
    };
    q.is = (col: string, v: unknown) => {
      filters[col] = v;
      return q;
    };
    q.insert = (v: Record<string, unknown>) => {
      if (table === "app_limit_hits") hits.push(v);
      return Promise.resolve({ data: null, error: null });
    };
    q.maybeSingle = () => Promise.resolve(answer());
    q.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(answer()).then(ok, no);
    return q;
  };
  const check = (args: Record<string, unknown>) => {
    if (row.place_id !== args.p_place_id) return { ok: false, code: "forbidden" };
    if (row.waiter_code_id) return { ok: true, outcome: "already", name: codes.find((c) => c.id === row.waiter_code_id)?.name };
    if (row.status === "accepted" || row.status === "paid") return { ok: false, code: "accepted" };
    if (row.status === "cancelled" || row.status === "expired") return { ok: false, code: "ended" };
    const max = Number(args.p_max_tries);
    if (row.code_tries >= max) return { ok: false, code: "locked", tries_left: 0 };
    const w = codes.find((c) => c.place_id === row.place_id && c.hash === args.p_code_hash && !c.disabled);
    if (w) {
      row.waiter_code_id = w.id;
      return { ok: true, outcome: "matched", waiter_code_id: w.id, name: w.name };
    }
    row.code_tries++;
    return row.code_tries >= max ? { ok: false, code: "locked", tries_left: 0 } : { ok: false, code: "wrong_code", tries_left: max - row.code_tries };
  };
  const end = (args: Record<string, unknown>) => {
    if (o.endFails) return { ok: false, code: "try_again" };
    if (row.status === "cancelled") return { ok: true, outcome: "already", ended_by: row.ended_by };
    // An accepted bill's payment row fails with it: its held credit is free.
    if (row.status === "accepted") row.held_at = null;
    row.status = "cancelled";
    row.ended_by = "waiter";
    row.cancel_reason = (args.p_reason as string | undefined) ?? "waiter_cancelled";
    return { ok: true, outcome: "ended", ended_by: "waiter", left_by: null, status_before: "sent" };
  };
  const rpc = (fn: string, args: Record<string, unknown>) => {
    rpcs.push({ fn, args });
    if (fn === "waiter_code_check") return Promise.resolve({ data: check(args), error: null });
    if (fn === "pay_bill_end") return Promise.resolve({ data: end(args), error: null });
    throw new Error(`unexpected rpc ${fn}`);
  };
  // publishToPlace's three calls (core/realtime.ts): each place event is kept.
  const channel = (topic: string) => ({
    httpSend: (_event: string, payload: unknown) => {
      published.push({ topic, payload });
      return Promise.resolve({ success: true });
    },
  });
  const realtime = { setAuth: () => Promise.resolve() };
  const removeChannel = () => Promise.resolve("ok");
  const admin = { from: chain, rpc, channel, realtime, removeChannel } as unknown as SupabaseClient;
  return { admin, row, rpcs, hits, lines, reads, published };
}

/** Runs `f` with console.log and console.error captured into `lines`. */
async function captured<T>(lines: string[], f: () => Promise<T>): Promise<T> {
  const { log, error } = console;
  console.log = (...a: unknown[]) => lines.push(a.map(String).join(" "));
  console.error = (...a: unknown[]) => lines.push(a.map(String).join(" "));
  try {
    return await f();
  } finally {
    console.log = log;
    console.error = error;
  }
}

Deno.test("MESITA-5773: a code is four digits, nothing else", () => {
  for (const ok of ["0000", "1234", "9999"]) assertEquals(isWaiterCode(ok), true, ok);
  for (const bad of ["123", "12345", "12a4", " 1234", 1234, null, undefined, "١٢٣٤"]) assertEquals(isWaiterCode(bad), false, String(bad));
});

Deno.test("MESITA-5773: flag on, the right code stamps the bill and the read answers done with the name (auth)", async () => {
  const db = await codeDb({ flag: true, codes: [{ name: "Beto", digits: "1234" }] });
  assertEquals(await readBillCode(db.admin, db.row), { code_step: "needed", waiter_name: null });
  const r = await captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, PLACE, "1234", NOW));
  assertEquals(r, { status: 200, body: { ok: true, outcome: "matched", code_step: "done", waiter_name: "Beto" } });
  assertEquals(db.row.waiter_code_id, "c0");
  // The check runs on the server's own time and the limit's number.
  const check = db.rpcs.find((x) => x.fn === "waiter_code_check")!;
  assertEquals([check.args.p_now, check.args.p_max_tries, check.args.p_place_id], [new Date(NOW).toISOString(), 5, PLACE]);
  const code = await readBillCode(db.admin, db.row);
  assertEquals(code, { code_step: "done", waiter_name: "Beto" });
  const v = staffBillView({ ...bill, waiter_code_id: "c0" }, NOW, GRACE, null, code);
  assertEquals([v.code_step, v.waiter_name], ["done", "Beto"]);
});

Deno.test("MESITA-5773: flag on, Send before the code answers code_needed and sends nothing (auth)", async () => {
  const db = await codeDb({ flag: true, codes: [{ name: "Beto", digits: "1234" }] });
  const r = await billCodeRefusal(db.admin, BILL_ID, PLACE);
  assertEquals(r?.status, 409);
  assertEquals([r?.body.code, r?.body.code_step], ["code_needed", "needed"]);
  // No active code at the place: the same code, the step says why.
  const none = await codeDb({ flag: true, codes: [{ name: "Old", digits: "1234", disabled: true }] });
  const n = await billCodeRefusal(none.admin, BILL_ID, PLACE);
  assertEquals([n?.body.code, n?.body.code_step], ["code_needed", "no_codes"]);
  assertEquals(n?.body.error, "This place has no waiter codes yet. Ask the owner to create them.");
  assertEquals(await readBillCode(none.admin, none.row), { code_step: "no_codes", waiter_name: null });
  // Once the code is on the bill, Send goes on to pay_bill_send.
  const done = await codeDb({ flag: true, codes: [{ name: "Beto", digits: "1234" }], bill: { waiter_code_id: "c0" } });
  assertEquals(await billCodeRefusal(done.admin, BILL_ID, PLACE), null);
  // Another place's bill is left to pay_bill_send's own forbidden.
  assertEquals(await billCodeRefusal(db.admin, BILL_ID, OTHER), null);
  for (const d of [db, none, done]) assertEquals(d.rpcs, []);
});

Deno.test("MESITA-5773: another place's code, a disabled code and a wrong code answer the same refusal (auth)", async () => {
  const db = await codeDb({
    flag: true,
    limit: { max: 10, enabled: true },
    codes: [{ name: "Beto", digits: "1234" }, { name: "Gone", digits: "5555", disabled: true }, { name: "Elsewhere", digits: "7777", place: OTHER }],
  });
  const bodies = [];
  for (const typed of ["5555", "7777", "0000"]) {
    const r = await captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, PLACE, typed, NOW));
    assertEquals(r.status, 409);
    const { tries_left: _t, ...rest } = r.body;
    bodies.push(rest);
  }
  assertEquals(bodies[0], { ok: false, code: "wrong_code", error: "That code didn't work. Check it and try again." });
  assertEquals(bodies[1], bodies[0]);
  assertEquals(bodies[2], bodies[0]);
  assertEquals([db.row.code_tries, db.row.waiter_code_id], [3, null]);
  // A bill of another place is refused before any code is checked or counted.
  const other = await captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, OTHER, "7777", NOW));
  assertEquals([other.status, other.body.code, db.row.code_tries], [403, "forbidden", 3]);
});

Deno.test("MESITA-5773: the try that reaches the limit ends the checkout once, wrong_code_limit, one hit; further tries hear it ended (money)", async () => {
  const db = await codeDb({ flag: true, limit: { max: 3, enabled: true }, codes: [{ name: "Beto", digits: "1234" }] });
  const tries = [];
  for (const typed of ["0001", "0002", "0003", "1234", "0004"]) {
    tries.push(await captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, PLACE, typed, NOW)));
  }
  assertEquals(tries.map((t) => [t.body.code, t.body.tries_left]), [["wrong_code", 2], ["wrong_code", 1], ["wrong_code_limit", 0], ["ended", undefined], ["ended", undefined]]);
  assertEquals(tries[2].body.error, "Too many wrong codes. This checkout ended.");
  assertEquals(tries[3].body.error, "This ticket ended");
  assertEquals([db.row.status, db.row.cancel_reason, db.row.waiter_code_id], ["cancelled", "wrong_code_limit", null]);
  const ends = db.rpcs.filter((x) => x.fn === "pay_bill_end");
  assertEquals(ends.map((x) => [x.args.p_by, x.args.p_reason, x.args.p_place_id]), [["waiter", "wrong_code_limit", PLACE]]);
  assertEquals(db.hits, [{ key: "waiter_code_wrong_tries_per_checkout", subject: BILL_ID }]);
});

Deno.test("MESITA-5773: two last tries at once end the checkout once and log one hit (money, concurrent)", async () => {
  const db = await codeDb({ flag: true, limit: { max: 2, enabled: true }, codes: [{ name: "Beto", digits: "1234" }], bill: { code_tries: 1 } });
  const both = await captured(db.lines, () => Promise.all(["0001", "0002"].map((typed) => checkBillCode(db.admin, KEY, BILL_ID, PLACE, typed, NOW))));
  // The database counts under the bill's lock: one try reaches the limit, the
  // other finds the bill locked or ended; neither reads as a plain wrong code.
  for (const r of both) assertEquals(["wrong_code_limit", "ended"].includes(String(r.body.code)), true);
  assertEquals(db.hits.length, 1);
  assertEquals([db.row.status, db.row.cancel_reason], ["cancelled", "wrong_code_limit"]);
});

Deno.test("MESITA-5773: an ending that fails is retried by the next try; a held credit is never stranded (money)", async () => {
  const db = await codeDb({ flag: true, limit: { max: 1, enabled: true }, codes: [{ name: "Beto", digits: "1234" }], endFails: true });
  const r = await captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, PLACE, "0001", NOW));
  assertEquals(r.body.code, "wrong_code_limit");
  assertEquals(db.hits, []);
  // The bill stays locked: even the right code is refused, and the ending is asked again.
  const again = await captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, PLACE, "1234", NOW));
  assertEquals([again.body.code, db.row.waiter_code_id], ["wrong_code_limit", null]);
  assertEquals(db.rpcs.filter((x) => x.fn === "pay_bill_end").length, 2);
  // A code is checked only before the guest's Pay: an accepted bill (credit
  // held) is refused and never counted, so no code ending can strand its hold.
  const held = await codeDb({ flag: true, codes: [{ name: "Beto", digits: "1234" }], bill: { status: "accepted", held_at: before } });
  const h = await captured(held.lines, () => checkBillCode(held.admin, KEY, BILL_ID, PLACE, "0001", NOW));
  assertEquals([h.body.code, held.row.code_tries, held.rpcs.some((x) => x.fn === "pay_bill_end")], ["accepted", 0, false]);
});

Deno.test("MESITA-5773: the number of tries is Admin › Limits', 5 when it cannot be read, the ceiling when it is off", async () => {
  const quiet: string[] = [];
  const n = async (limit: LimitRow) => {
    const db = await codeDb({ flag: true, limit });
    return await captured(quiet, () => waiterCodeTries(db.admin));
  };
  assertEquals(await n({ max: 7, enabled: true }), 7);
  assertEquals(await n(null), 5);
  assertEquals(await n("error"), 5);
  assertEquals(await n({ max: 7, enabled: false }), LIMIT_CEILINGS.waiter_code_wrong_tries_per_checkout);
});

Deno.test("MESITA-5773: a place with no active code cannot check out; nothing is counted", async () => {
  const db = await codeDb({ flag: true, codes: [] });
  const r = await captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, PLACE, "1234", NOW));
  assertEquals([r.status, r.body.code, r.body.code_step], [409, "no_codes", "no_codes"]);
  assertEquals(r.body.error, "This place has no waiter codes yet. Ask the owner to create them.");
  assertEquals(db.rpcs, []);
});

Deno.test("MESITA-5773: flag off, the read is code_step off and Send reads nothing more", async () => {
  const db = await codeDb({ flag: false, codes: [{ name: "Beto", digits: "1234" }] });
  assertEquals(await readBillCode(db.admin, db.row), CODE_OFF);
  assertEquals(await billCodeRefusal(db.admin, BILL_ID, PLACE), null);
  assertEquals(db.rpcs, []);
  // The waiter's view with no code read is the two fields at off.
  const v = staffBillView(bill, NOW, GRACE);
  assertEquals([v.code_step, v.waiter_name], ["off", null]);
});

/** Runs `f` with Date.now() at NOW. MESITA-5949: endTicket's log line counts
 *  secs_since_created from the wall clock, so on a run whose clock made that
 *  number contain a typed code (8642 one day) the secrecy check below failed.
 *  At NOW the line reads the same on every run. */
async function atNow<T>(f: () => Promise<T>): Promise<T> {
  const real = Date.now;
  Date.now = () => NOW;
  try {
    return await f();
  } finally {
    Date.now = real;
  }
}

Deno.test("MESITA-5773: the code never appears in a log line, an answer or an error", async () => {
  const db = await codeDb({ flag: true, limit: { max: 2, enabled: true }, codes: [{ name: "Beto", digits: "4321" }] });
  const answers = [];
  for (const typed of ["8642", "9753", "4321"]) answers.push(await atNow(() => captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, PLACE, typed, NOW))));
  const hashes = await Promise.all(["8642", "9753", "4321"].map((d) => waiterCodeHash(KEY, PLACE, d)));
  const text = JSON.stringify([db.lines, answers]);
  for (const secret of ["8642", "9753", "4321", ...hashes]) assertEquals(text.includes(secret), false, secret);
  assertEquals(db.lines.length > 0, true);
  // The ending's line is the clock-free one: the bill ended 0 s after it opened.
  assertEquals(db.lines.some((l) => l.includes('"secs_since_created":0')), true);
});

Deno.test("MESITA-5949: pay_bill_send's own code_needed reads as the Edge Function's, step and sentence (auth)", () => {
  assertEquals(billRefusal({ ok: false, code: "code_needed", code_step: "needed" }), {
    status: 409,
    body: { code_step: "needed", ok: false, code: "code_needed", error: "Type your waiter code first" },
  });
  assertEquals(billRefusal({ ok: false, code: "code_needed", code_step: "no_codes" }), {
    status: 409,
    body: { code_step: "no_codes", ok: false, code: "code_needed", error: "This place has no waiter codes yet. Ask the owner to create them." },
  });
});

// ── MESITA-5933: the code holds before the switch goes on ──────────────────

Deno.test("MESITA-5933: flag unread, Send is refused 503 code_unchecked and nothing is sent (money, fail closed)", async () => {
  const db = await codeDb({ flag: "error", codes: [{ name: "Beto", digits: "1234" }] });
  const r = await captured(db.lines, () => billCodeRefusal(db.admin, BILL_ID, PLACE));
  assertEquals(r, { status: 503, body: { ok: false, code: "code_unchecked", error: "Couldn't check the waiter code. Try again." } });
  // Not one read past the flag, no rpc: the door returns before pay_bill_send.
  assertEquals(db.reads, ["app_config"]);
  assertEquals(db.rpcs, []);
  // Even a bill that already holds its code waits for a readable flag.
  const done = await codeDb({ flag: "error", codes: [{ name: "Beto", digits: "1234" }], bill: { waiter_code_id: "c0" } });
  assertEquals((await captured(done.lines, () => billCodeRefusal(done.admin, BILL_ID, PLACE)))?.body.code, "code_unchecked");
  // Two Sends at once while the flag is unread: both refused, neither sends.
  const both = await captured(db.lines, () => Promise.all([billCodeRefusal(db.admin, BILL_ID, PLACE), billCodeRefusal(db.admin, BILL_ID, PLACE)]));
  assertEquals(both.map((x) => x?.body.code), ["code_unchecked", "code_unchecked"]);
  assertEquals(db.rpcs, []);
});

Deno.test("MESITA-5933: with no valid scan token the code door answers the same whatever the flag, and reads nothing (auth)", async () => {
  const stale = await mintScanToken(KEY, PLACE, 0, NOW - 24 * 3600_000);
  const elsewhere = await mintScanToken(KEY, OTHER, 0, NOW);
  const bodies = [
    { bill_id: BILL_ID, place_id: PLACE, code: "1234" },
    { bill_id: BILL_ID, place_id: PLACE, code: "1234", staff_token: "s1.nope" },
    { bill_id: BILL_ID, place_id: PLACE, code: "1234", staff_token: stale },
    { bill_id: BILL_ID, place_id: PLACE, code: "1234", staff_token: elsewhere },
    { bill_id: BILL_ID, place_id: PLACE, code: "1234", staff_token: await mintScanToken("another-key", PLACE, 0, NOW) },
  ];
  const answers = [];
  for (const flag of [true, false, "error"] as const) {
    const db = await codeDb({ flag, codes: [{ name: "Beto", digits: "1234" }] });
    for (const body of bodies) answers.push(await captured(db.lines, () => billCodeDoor(db.admin, KEY, body, NOW)));
    assertEquals(db.reads, [], `flag ${flag}: nothing read before the token`);
    assertEquals(db.row.code_tries, 0);
  }
  for (const a of answers) assertEquals(a, { status: 403, body: { ok: false, code: "scan_needed", error: "Scan the guest's QR again" } });
});

Deno.test("MESITA-5933: with a valid token the door reads the flag: off not_available, unread throws, on checks the code", async () => {
  const body = { bill_id: BILL_ID, place_id: PLACE, code: "1234", staff_token: await mintScanToken(KEY, PLACE, 0, NOW) };
  const off = await codeDb({ flag: false, codes: [{ name: "Beto", digits: "1234" }] });
  assertEquals(await billCodeDoor(off.admin, KEY, body, NOW), { status: 404, body: { ok: false, code: "not_available", error: "Waiter codes are not on yet" } });
  assertEquals(off.rpcs, []);
  const unread = await codeDb({ flag: "error", codes: [{ name: "Beto", digits: "1234" }] });
  await assertRejects(() => billCodeDoor(unread.admin, KEY, body, NOW), Error, "app_config");
  assertEquals(unread.rpcs, []);
  const on = await codeDb({ flag: true, codes: [{ name: "Beto", digits: "1234" }] });
  const r = await captured(on.lines, () => billCodeDoor(on.admin, KEY, body, NOW));
  assertEquals([r.status, r.body.outcome, r.body.waiter_name], [200, "matched", "Beto"]);
  // The body's shape is refused before the token, the same for every flag.
  assertEquals((await billCodeDoor(on.admin, KEY, { ...body, code: "12" }, NOW)).body.code, "bad_request");
  assertEquals((await billCodeDoor(on.admin, KEY, { ...body, bill_id: "x" }, NOW)).body.code, "bad_request");
});

Deno.test("MESITA-6209: bumping the place's epoch refuses every token minted before it, at once (auth)", async () => {
  const old = await mintScanToken(KEY, PLACE, 0, NOW);
  const db = await codeDb({ flag: true, codes: [{ name: "Beto", digits: "1234" }], epoch: 1 });
  const refused = await captured(db.lines, () => billCodeDoor(db.admin, KEY, { bill_id: BILL_ID, place_id: PLACE, code: "1234", staff_token: old }, NOW));
  assertEquals([refused.status, refused.body.code], [403, "scan_needed"]);
  assertEquals(db.row.code_tries, 0);
  // A token minted at the new epoch works; one minted ahead of it does not.
  const fresh = await mintScanToken(KEY, PLACE, 1, NOW);
  assertEquals((await captured(db.lines, () => billCodeDoor(db.admin, KEY, { bill_id: BILL_ID, place_id: PLACE, code: "1234", staff_token: fresh }, NOW))).status, 200);
  const ahead = await mintScanToken(KEY, PLACE, 2, NOW);
  assertEquals((await billCodeDoor(db.admin, KEY, { bill_id: BILL_ID, place_id: PLACE, code: "1234", staff_token: ahead }, NOW)).status, 403);
});

Deno.test("MESITA-5933: a matched code tells the place once; a replay or a wrong code tells nothing", async () => {
  const db = await codeDb({ flag: true, codes: [{ name: "Beto", digits: "1234" }] });
  await captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, PLACE, "0000", NOW));
  assertEquals(db.published, []);
  await captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, PLACE, "1234", NOW));
  assertEquals(db.published, [{ topic: `place:${PLACE}`, payload: { kind: "bill", id: BILL_ID } }]);
  const again = await captured(db.lines, () => checkBillCode(db.admin, KEY, BILL_ID, PLACE, "1234", NOW));
  assertEquals(again.body.outcome, "already");
  assertEquals(db.published.length, 1);
});

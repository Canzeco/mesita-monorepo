// MESITA-5777: a waiter's cancel carries its reason and a short note to the
// server. pay_bill_end's own refusals and storage are pinned by pgTAP
// (ticket_status.test.sql, MESITA-5702); here the door: what it accepts, what
// it sends to pay_bill_end, and what each side reads back.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { VISIT_CANCEL_REASONS } from "../tickets/catalog.ts";
import { PAY_BILL_GRACE_DEFAULT } from "../wallet/money-config.ts";
import { cancelWhy, closeBillAction, WAITER_CANCEL_NOTE_MAX, WAITER_CANCEL_REASONS } from "./close-bill.ts";
import { type BillRow, guestBillView, staffBillView } from "./pay-bill.ts";

const NOW = Date.parse("2026-12-04T12:00:00Z");
const later = "2026-12-04T12:10:00Z";
const before = "2026-12-04T11:50:00Z";
const bill: BillRow = {
  id: "b", consumer_id: "c", place_id: "p", livemode: false, currency: "mxn", status: "sent", version: 1,
  bill_cents: 50000, tip_cents: 5000, expires_at: later, created_at: before, updated_at: before,
  received_version: null, took_cents: null, left_by: null,
  deadline_at: later, ended_by: null, not_mine: false, quote: null,
  tender: null, credit_cents: null, cash_cents: null, card_cents: null, held_at: null, charging_at: null,
  paid_at: null, needs_review_at: null, ending_at: null, end_reason: null, ticket: null,
};
const staff = { placeId: "p", keyHash: "k" };

/** A row in memory and a pay_bill_end that behaves like the SQL one: it
 *  refuses a paid bill, ends a live one once (the first caller's reason and
 *  note win; the trigger stores waiter_cancelled when none is sent) and
 *  answers `already` after. Calls run one at a time, as the row lock makes
 *  them. Every other read and write (the guest's notification, the place's
 *  broadcast) answers nothing. */
function fakeDb(row: Partial<BillRow> & { cancel_note?: string | null } = {}) {
  const db = { ...bill, cancel_reason: null as string | null, cancel_note: null as string | null, ...row };
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  let queue = Promise.resolve();
  const chain: unknown = new Proxy(() => {}, {
    get: (_t, k) => k === "then" ? (ok: (v: unknown) => unknown) => ok({ data: [], error: null }) : () => chain,
    apply: () => chain,
  });
  const admin = {
    from: () => chain,
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      const run = queue.then(() => {
        if (fn === "pay_bill_receive") {
          if (db.status === "cancelled") return { ok: false, code: "ended" };
          db.status = "paid";
          return { ok: true, outcome: "paid" };
        }
        if (fn !== "pay_bill_end") return { ok: false, code: "gone" };
        if (db.ended_by) return { ok: true, outcome: "already", ended_by: db.ended_by, left_by: null };
        if (db.status === "paid") return { ok: false, code: "paid", tab_id: db.id };
        const reason = (args.p_reason as string | undefined) ?? null;
        const note = typeof args.p_note === "string" ? args.p_note.trim() || null : null;
        if ((reason && !(reason in VISIT_CANCEL_REASONS)) || (note && [...note].length > WAITER_CANCEL_NOTE_MAX)) {
          return { ok: false, code: "bad_request" };
        }
        Object.assign(db, { status: "cancelled", ended_by: "waiter", cancel_reason: reason ?? "waiter_cancelled", cancel_note: note });
        return { ok: true, outcome: "ended", ended_by: "waiter", left_by: null, status_before: "sent" };
      });
      queue = run.then(() => {});
      return run.then((data) => ({ data, error: null }));
    },
  } as unknown as SupabaseClient;
  return { db, calls, admin };
}

/** endTicket logs each ending; the place's broadcast refuses the test's ids. */
async function quietly<T>(f: () => Promise<T>): Promise<T> {
  const { log, error } = console;
  console.log = () => {};
  console.error = () => {};
  try {
    return await f();
  } finally {
    console.log = log;
    console.error = error;
  }
}

const cancel = (admin: SupabaseClient, extra: Record<string, unknown> = {}) =>
  quietly(async () => {
    const res = await closeBillAction(admin, bill, staff, { action: "cancel", ...extra });
    return { status: res.status, body: await res.json() as Record<string, unknown> };
  });

Deno.test("MESITA-5777: the waiter's six reasons are catalog keys, and no system reason is one", () => {
  for (const r of WAITER_CANCEL_REASONS) assertEquals(r in VISIT_CANCEL_REASONS, true);
  assertEquals([...WAITER_CANCEL_REASONS], ["not_same_person", "wrong_amount", "guest_left", "technical_problem", "guest_asked", "other"]);
  for (const r of ["timed_out", "wrong_code_limit", "waiter_cancelled", "not_my_bill", "closed"]) {
    assertEquals(cancelWhy({ reason: r }).ok, false);
  }
});

Deno.test("MESITA-5777: a note is plain text, trimmed, at most 140 characters, and needs a reason", () => {
  assertEquals(cancelWhy({}), { ok: true, reason: null, note: null });
  assertEquals(cancelWhy({ reason: "other", note: "  Left\n\tthe  table  " }), { ok: true, reason: "other", note: "Left the table" });
  assertEquals(cancelWhy({ reason: "other", note: "   " }), { ok: true, reason: "other", note: null });
  assertEquals(cancelWhy({ note: "   " }), { ok: true, reason: null, note: null });
  assertEquals(cancelWhy({ reason: "other", note: "é".repeat(140) }).ok, true);
  assertEquals(cancelWhy({ reason: "other", note: "é".repeat(141) }).ok, false);
  // MESITA-5938: code points, as the waiter's field counts: 140 emoji are 280 UTF-16 units.
  assertEquals(cancelWhy({ reason: "other", note: "😀".repeat(WAITER_CANCEL_NOTE_MAX) }).ok, true);
  assertEquals(cancelWhy({ reason: "other", note: "😀".repeat(WAITER_CANCEL_NOTE_MAX + 1) }).ok, false);
  assertEquals(cancelWhy({ reason: "other", note: "a\u0000b" }).ok, false);
  assertEquals(cancelWhy({ reason: "other", note: 42 }).ok, false);
  assertEquals(cancelWhy({ reason: "WRONG_AMOUNT" }).ok, false);
  assertEquals(cancelWhy({ note: "Paying at the bar" }).ok, false);
});

Deno.test("MESITA-5777: a cancel with a reason and a note stores both; both reads answer the reason, neither the note", async () => {
  const { db, calls, admin } = fakeDb();
  const r = await cancel(admin, { reason: "wrong_amount", note: " Typed 5,000 for 500 " });
  assertEquals([r.status, r.body], [200, { ok: true, outcome: "cancelled" }]);
  assertEquals(calls.map((c) => c.fn), ["pay_bill_end"]);
  assertEquals([calls[0].args.p_by, calls[0].args.p_reason, calls[0].args.p_note], ["waiter", "wrong_amount", "Typed 5,000 for 500"]);
  assertEquals([db.cancel_reason, db.cancel_note], ["wrong_amount", "Typed 5,000 for 500"]);
  // The guest's and the waiter's bill reads: the reason, never the note.
  for (const v of [guestBillView(db, NOW, PAY_BILL_GRACE_DEFAULT), staffBillView(db, NOW, PAY_BILL_GRACE_DEFAULT)]) {
    assertEquals([v.ticket_status, v.cancel_reason], ["cancelled", "wrong_amount"]);
    assertEquals(JSON.stringify(v).includes("Typed 5,000"), false);
  }
});

Deno.test("MESITA-5777: a cancel with no reason still ends the bill and stores waiter_cancelled", async () => {
  const { db, calls, admin } = fakeDb();
  const r = await cancel(admin);
  assertEquals([r.status, r.body.outcome], [200, "cancelled"]);
  assertEquals(["p_reason" in calls[0].args, "p_note" in calls[0].args], [false, false]);
  assertEquals([db.status, db.cancel_reason, db.cancel_note], ["cancelled", "waiter_cancelled", null]);
});

Deno.test("MESITA-5777: a reason outside the six, a long note, or a note alone answers 400 and the bill stays live", async () => {
  for (const extra of [
    { reason: "timed_out" },
    { reason: "nope" },
    { reason: "other", note: "x".repeat(141) },
    { note: "Paying at the bar" },
  ]) {
    const { db, calls, admin } = fakeDb();
    const r = await cancel(admin, extra);
    assertEquals([r.status, r.body.code], [400, "bad_request"]);
    assertEquals(calls.length, 0);
    assertEquals([db.status, db.ended_by, db.cancel_reason], ["sent", null, null]);
  }
  // pay_bill_end's own refusal answers 400 too, not a 409.
  const { admin } = fakeDb();
  const r = await quietly(async () => {
    const res = await closeBillAction(
      { rpc: () => Promise.resolve({ data: { ok: false, code: "bad_request" }, error: null }), from: admin.from } as unknown as SupabaseClient,
      bill, staff, { action: "cancel", reason: "other" },
    );
    return { status: res.status, body: await res.json() as Record<string, unknown> };
  });
  assertEquals([r.status, r.body.code], [400, "bad_request"]);
});

Deno.test("MESITA-5777: a cancel on a paid bill is refused as before, and stores no reason (money)", async () => {
  const { db, admin } = fakeDb({ status: "paid", paid_at: before });
  const r = await cancel(admin, { reason: "wrong_amount", note: "too late" });
  assertEquals([r.status, r.body.code, r.body.tab_id], [409, "paid", "b"]);
  assertEquals([db.status, db.cancel_reason, db.cancel_note], ["paid", null, null]);
});

Deno.test("MESITA-5777: two phones at once: the first cancel's reason is stored, a paid bill is never cancelled (concurrent, money)", async () => {
  // Two waiters' ✕ at the same moment: one ends it, the other reads already.
  const a = fakeDb();
  const [one, two] = await Promise.all([
    cancel(a.admin, { reason: "guest_left" }),
    cancel(a.admin, { reason: "wrong_amount", note: "second" }),
  ]);
  assertEquals([one.status, two.status], [200, 200]);
  assertEquals([a.db.cancel_reason, a.db.cancel_note], ["guest_left", null]);

  // Receive (it pays) and a ✕ at once: whichever runs first wins, and a paid
  // bill never carries a cancel reason.
  const b = fakeDb();
  const [paid, cancelled] = await quietly(() =>
    Promise.all([
      closeBillAction(b.admin, { ...bill, status: "accepted" }, staff, { action: "receive", version: 1 }).then((res) => res.status),
      cancel(b.admin, { reason: "technical_problem" }).then((res) => res.status),
    ])
  );
  assertEquals([paid, cancelled], [200, 409]);
  assertEquals([b.db.status, b.db.cancel_reason], ["paid", null]);
});

Deno.test("MESITA-6165: received on a bill the guest has not accepted answers 409 not_accepted and calls no RPC", async () => {
  for (const status of ["sent", "open", "declined"] as const) {
    const { calls, admin } = fakeDb();
    const res = await quietly(() => closeBillAction(admin, { ...bill, status }, staff, { action: "received" }));
    const body = await res.json() as Record<string, unknown>;
    assertEquals([res.status, body.code], [409, "not_accepted"]);
    assertEquals(calls.length, 0);
  }
});

Deno.test("MESITA-6165: received on an accepted bill pays it at the bill's own version with the staff's key", async () => {
  const { db, calls, admin } = fakeDb({ status: "accepted", version: 7 });
  const res = await quietly(() => closeBillAction(admin, { ...bill, status: "accepted", version: 7 }, staff, { action: "received", version: 99 }));
  assertEquals([res.status, (await res.json() as Record<string, unknown>).outcome], [200, "received"]);
  assertEquals(calls.map((c) => c.fn), ["pay_bill_receive"]);
  assertEquals(calls[0].args, { p_bill_id: "b", p_place_id: "p", p_version: 7, p_key_hash: "k" });
  assertEquals(db.status, "paid");
});

Deno.test("MESITA-6165: received on a paid bill answers already and calls no RPC", async () => {
  const { calls, admin } = fakeDb();
  const res = await quietly(() => closeBillAction(admin, { ...bill, status: "paid" }, staff, { action: "received" }));
  assertEquals([res.status, (await res.json() as Record<string, unknown>).outcome], [200, "already"]);
  assertEquals(calls.length, 0);
});

Deno.test("MESITA-6165: receive passes the version on the waiter's screen, not the row's", async () => {
  const { calls, admin } = fakeDb({ status: "accepted" });
  await quietly(() => closeBillAction(admin, { ...bill, status: "accepted", version: 3 }, staff, { action: "receive", version: 2 }));
  assertEquals(calls.map((c) => [c.fn, c.args.p_version, c.args.p_key_hash]), [["pay_bill_receive", 2, "k"]]);
});

Deno.test("MESITA-6165: a received refused as ended answers 409 expired, the bill stays unpaid", async () => {
  const { db, admin } = fakeDb({ status: "cancelled" });
  const res = await quietly(() => closeBillAction(admin, { ...bill, status: "accepted" }, staff, { action: "received" }));
  const body = await res.json() as Record<string, unknown>;
  assertEquals([res.status, body.code], [409, "expired"]);
  assertEquals(db.status, "cancelled");
});

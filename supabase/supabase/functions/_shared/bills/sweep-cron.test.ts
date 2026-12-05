// MESITA-5720 — the bill sweep's tick: a ticket past its clock ends by the
// timer and a silent side ends as that side leaving; a paid bill and one whose
// payment is going through are never ended; two ticks meeting on one ticket
// end it once and tell the guest once; one sweep that throws never stops the
// other. The door itself (pay_bill_end) is pinned in pgTAP:
// pay_bill_deadline.test.sql and pay_bill_credits_concurrent.test.sql.

import { assertEquals } from "jsr:@std/assert@1";
import { DUE_SLACK_MS, FOLLOW_MAX_SWEEPS, FOLLOW_WINDOW_MS, followBillsDue, runBillsSweep } from "./sweep-cron.ts";
import type { BillRow } from "./pay-bill.ts";
import { type FakeOp, fakeAdmin } from "../testing/fake-admin.ts";

const NOW = Date.parse("2026-12-04T12:00:00Z");
const at = (s: number) => new Date(NOW - s * 1000).toISOString();

function bill(id: string, over: Partial<BillRow> = {}): BillRow {
  return {
    id, consumer_id: `guest-${id}`, place_id: "p", livemode: false, currency: "mxn", status: "sent", version: 1,
    bill_cents: 50000, tip_cents: 5000, expires_at: at(-600), created_at: at(0), updated_at: at(0),
    received_version: null, took_cents: null, left_by: null,
    deadline_at: at(-600), ended_by: null, not_mine: false,
    quote: null, tender: null, credit_cents: null, cash_cents: null, card_cents: null, held_at: null, charging_at: null,
    paid_at: null, needs_review_at: null, ending_at: null, end_reason: null, ticket: null,
    ...over,
  } as BillRow;
}

/** The two reads of pay_bills: the timer's (past the clock) and the silent one's (still on it). */
const isTimerRead = (op: FakeOp) => op.table === "pay_bills" && "deadline_at:lte" in op.filters;
const isSilentRead = (op: FakeOp) => op.table === "pay_bills" && "deadline_at:gt" in op.filters;

/** A database of bills behind pay_bill_end's rules: `already` once ended, a
 *  paid bill and one whose payment is going through refused. */
function db(due: BillRow[], silent: BillRow[] = []) {
  const state = new Map<string, { status: string; charging: boolean; ended: boolean }>();
  for (const b of [...due, ...silent]) state.set(b.id, { status: b.status, charging: b.charging_at !== null, ended: false });
  return fakeAdmin({
    table: (op) => {
      if (isTimerRead(op)) return { data: due };
      if (isSilentRead(op)) return { data: silent };
      return { data: [] };
    },
    rpc: (name, args) => {
      if (name !== "pay_bill_end") return { data: { ok: true } };
      const row = state.get(String(args.p_bill_id));
      if (!row) return { data: { ok: false, code: "gone" } };
      if (row.ended) return { data: { ok: true, outcome: "already", ended_by: "timer", left_by: null } };
      if (row.status === "paid") return { data: { ok: false, code: "paid" } };
      if (row.status === "accepted" && row.charging) return { data: { ok: false, code: "confirming" } };
      row.ended = true;
      return { data: { ok: true, outcome: "ended", ended_by: args.p_by === "timer" ? "timer" : null, left_by: null, status_before: row.status } };
    },
  });
}

const told = (ops: FakeOp[]) =>
  ops.filter((o) => o.table === "consumer_notifications" && o.kind === "insert").map((o) => (o.payload as { payload: { key: string } }).payload.key);
const ends = (rpcs: Array<{ name: string; args: Record<string, unknown> }>) =>
  rpcs.filter((r) => r.name === "pay_bill_end").map((r) => `${r.args.p_bill_id}:${r.args.p_by}`);

Deno.test("a ticket past its clock ends by the timer and the guest is told once", async () => {
  const fake = db([bill("late", { deadline_at: at(5) })]);
  const r = await runBillsSweep({ admin: fake.client, livemode: false, now: () => NOW });
  assertEquals(r.timer, { ended: 1, failed: 0 });
  assertEquals(r.silent, { ended: 0, failed: 0 });
  assertEquals(r.errors, []);
  assertEquals(ends(fake.rpcs), ["late:timer"]);
  assertEquals(told(fake.ops), ["late"]);
});

Deno.test("MONEY: a paid bill and a bill whose payment is going through are never ended by the sweep", async () => {
  // Both can still be read by the sweep: a payment that closes between the
  // read and the end, and an accepted bill past its clock while Stripe confirms.
  const paid = bill("paid", { status: "paid", deadline_at: at(5), paid_at: at(1) });
  const charging = bill("charging", { status: "accepted", deadline_at: at(5), charging_at: at(20), tender: "card" });
  const fake = db([paid, charging], [bill("silent-charging", { status: "accepted", charging_at: at(20), updated_at: at(400), guest_seen_at: at(400), waiter_seen_at: at(400) })]);
  const r = await runBillsSweep({ admin: fake.client, livemode: false, now: () => NOW });
  assertEquals(r.timer, { ended: 0, failed: 0 });
  assertEquals(r.silent, { ended: 0, failed: 0 });
  assertEquals(r.errors, []);
  // The door was asked and refused; a payment going through is never even "silent".
  assertEquals(ends(fake.rpcs), ["paid:timer", "charging:timer"]);
  assertEquals(told(fake.ops), [], "no guest is told a paid or confirming bill ended");
});

Deno.test("CONCURRENT: two ticks meeting on one ticket end it once and tell the guest once", async () => {
  // The deploy overlap (the old settle tick and the new job) and two slow ticks.
  const fake = db([bill("one", { deadline_at: at(5) }), bill("two", { status: "accepted", deadline_at: at(90), tender: "cash" })]);
  const deps = { admin: fake.client, livemode: false, now: () => NOW };
  const [a, b] = await Promise.all([runBillsSweep(deps), runBillsSweep(deps)]);
  assertEquals(a.timer.ended + b.timer.ended, 2, "each ticket is ended by exactly one of the two ticks");
  assertEquals(a.timer.failed + b.timer.failed, 0, "the second end reads `already`: not a failure");
  assertEquals(ends(fake.rpcs).length, 4);
  assertEquals(told(fake.ops).sort(), ["one", "two"]);
  // And a third tick after them changes nothing.
  const c = await runBillsSweep(deps);
  assertEquals(c.timer, { ended: 0, failed: 0 });
  assertEquals(told(fake.ops).length, 2);
});

Deno.test("a ticket whose side went silent ends as that side leaving; a side still inside its limit does not", async () => {
  const gone = bill("gone", { updated_at: at(200), guest_seen_at: at(200), waiter_seen_at: at(200) });
  const guestGone = bill("guest-gone", { received_version: 1, updated_at: at(200), guest_seen_at: at(200), waiter_seen_at: at(1) });
  // Inside the guest's 30 s default (MESITA-5823).
  const waiting = bill("waiting", { received_version: 1, updated_at: at(29), guest_seen_at: at(29), waiter_seen_at: at(1) });
  const fake = db([], [gone, guestGone, waiting]);
  const r = await runBillsSweep({ admin: fake.client, livemode: false, now: () => NOW });
  assertEquals(r.silent, { ended: 2, failed: 0 });
  assertEquals(ends(fake.rpcs), ["gone:left:waiter", "guest-gone:left:guest"]);
  assertEquals(told(fake.ops), ["gone", "guest-gone"]);
});

Deno.test("the sweep reads only this key's universe and only live tickets", async () => {
  const fake = db([]);
  await runBillsSweep({ admin: fake.client, livemode: true, now: () => NOW });
  const reads = fake.ops.filter((o) => o.table === "pay_bills");
  assertEquals(reads.length, 2);
  for (const op of reads) {
    assertEquals(op.kind, "select");
    assertEquals(op.filters.livemode, true);
    assertEquals(op.filters["status:in"], ["open", "sent", "declined", "accepted"]);
    assertEquals(op.filters["ended_by:is"], null);
    assertEquals(op.filters["left_by:is"], null);
  }
  assertEquals(reads.find(isTimerRead)?.filters["deadline_at:lte"], new Date(NOW).toISOString());
});

Deno.test("a sweep that throws is reported and the other still runs; an end that fails is counted, never thrown", async () => {
  const due = [bill("late", { deadline_at: at(5) })];
  const silent = [bill("gone", { updated_at: at(200), guest_seen_at: at(200), waiter_seen_at: at(200) })];
  const broken = fakeAdmin({
    table: (op) => isTimerRead(op) ? { error: { message: "timeout" } } : isSilentRead(op) ? { data: silent } : { data: [] },
    rpc: () => ({ data: { ok: true, outcome: "ended", ended_by: null, left_by: "waiter", status_before: "sent" } }),
  });
  const r = await runBillsSweep({ admin: broken.client, livemode: false, now: () => NOW });
  assertEquals(r.errors, ["timer"]);
  assertEquals(r.timer, { ended: 0, failed: 0 });
  assertEquals(r.silent, { ended: 1, failed: 0 });

  const failing = fakeAdmin({
    table: (op) => isTimerRead(op) ? { data: due } : { data: [] },
    rpc: () => ({ error: { message: "deadlock detected" } }),
  });
  const f = await runBillsSweep({ admin: failing.client, livemode: false, now: () => NOW });
  assertEquals(f.timer, { ended: 0, failed: 1 });
  assertEquals(f.errors, []);
});

// ── MESITA-5940: a quiet side ends at its stated time, not up to a minute later ──

Deno.test("MESITA-5940: after its tick the sweep waits for each due ticket and sweeps at its moment", async () => {
  const fake = db([]);
  let clock = NOW;
  const dues = [NOW + 12_000, NOW + 40_000];
  const slept: number[] = [];
  const asked: number[] = [];
  const reports = await followBillsDue({
    admin: fake.client,
    livemode: false,
    now: () => clock,
    nextDue: (nowMs) => {
      asked.push(nowMs - NOW);
      return Promise.resolve(dues.find((d) => d > nowMs) ?? null);
    },
    sleep: (ms) => {
      slept.push(ms);
      clock += ms;
      return Promise.resolve();
    },
  }, NOW);
  // Each due moment plus the slack, then nothing more inside the window.
  assertEquals(slept, [12_000 + DUE_SLACK_MS, 28_000]);
  assertEquals(reports.length, 2);
  assertEquals(asked, [0, 12_000 + DUE_SLACK_MS, 40_000 + DUE_SLACK_MS]);
});

Deno.test("MESITA-5940: a ticket due after the window is left to the next tick, and a failed lookup stops", async () => {
  const fake = db([]);
  const late = await followBillsDue({
    admin: fake.client, livemode: false, now: () => NOW,
    nextDue: () => Promise.resolve(NOW + FOLLOW_WINDOW_MS),
    sleep: () => Promise.reject(new Error("must not wait")),
  }, NOW);
  assertEquals(late, []);
  const failed = await followBillsDue({
    admin: fake.client, livemode: false, now: () => NOW,
    nextDue: () => Promise.reject(new Error("db down")),
    sleep: () => Promise.reject(new Error("must not wait")),
  }, NOW);
  assertEquals(failed, []);
});

Deno.test("MESITA-5940: the follow-up never runs more than FOLLOW_MAX_SWEEPS sweeps", async () => {
  const fake = db([]);
  let clock = NOW;
  const reports = await followBillsDue({
    admin: fake.client, livemode: false, now: () => clock,
    // Always something due one millisecond from now.
    nextDue: (nowMs) => Promise.resolve(nowMs + 1),
    sleep: (ms) => {
      clock += ms;
      return Promise.resolve();
    },
  }, NOW);
  assertEquals(reports.length <= FOLLOW_MAX_SWEEPS, true);
});

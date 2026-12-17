// The engine's cancel_notice launch, run for real (MESITA-5945) against one
// in-memory ticket whose reservation_write judges guards as the SQL does.
//
// A cancel that lands while a notice about the live table is claimed but not
// yet placed (MESITA-5927): the cancel cannot arm its own notice (MESITA-5919),
// the reaper puts the claim back with no outcome, and the engine must still
// leave the side that did not cancel told about it. A release owed after a
// wrong number is never rung to the number that proved wrong. Data-loss
// class: a place never told is a Mesita-made no-show.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { launchReservationCall } from "./call-launch.ts";
import { wrongLineStop } from "./call-launch-gates.ts";
import { REAP_UNPLACED, reaperTakes } from "./call-outcome-sweep.ts";
import { NO_GUEST_CALLS } from "./guest-calls.ts";
import { keepOriginalPatch } from "./reservation-change.ts";
import { offerTakenNoticePatch } from "./reservation-confirm.ts";
import { guestTellsSettled } from "./reservation-doc.ts";
import { OUTAGE_MAX_RETRIES } from "./reservation-run.ts";
import { reservationFromNumber } from "../integrations/elevenlabs/elevenlabs.ts";
import type { SqlGuard } from "./reservation-split.ts";

type Row = Record<string, unknown>;

const PLACE_PHONE = "+525512345678";
const FUTURE = new Date(Date.now() + 2 * 86_400_000).toISOString();

/** The notice call row's columns (reservation_calls, kind notice). */
type Notice = { subkind: string | null; status: string; attempts: number; next_at: string | null; conversation_id: string | null; note: string | null };

/** One ticket: its own columns (SQL names) and its notice call. `stale`, when
 *  set, is what every read answers instead (a read taken before another
 *  engine wrote); the writes are judged against the live ticket. */
function fakeDb(row: Row, notice: Partial<Notice>, place: Row = { phone: PLACE_PHONE }) {
  const db = {
    row: {
      id: "t1",
      consumer_id: "guest-1",
      reference_code: "48213907",
      reserved_at: FUTURE,
      party_size: 2,
      notes: null,
      place_id: "p1",
      is_test: false,
      place_phone: PLACE_PHONE,
      consumer_phone: "+525500000000",
      consumer_notify: "call",
      confirm_notify: null,
      alternatives: [],
      cancelled_by: null,
      outage_retries: 0,
      modification_of: null,
      reported_verdict: "confirmed",
      guest_first_name: "Ana",
      guest_last_name: null,
      time_window_minutes: null,
      seating: null,
      consumer_confirmed_at: null,
      run_id: "run-0",
      ...row,
    } as Row,
    notice: { subkind: null, status: "none", attempts: 0, next_at: null, conversation_id: null, note: null, ...notice } as Notice,
    stale: null as { row: Row; notice: Notice } | null,
    reads: 0,
    claims: 0,
    writes: 0,
    /** The other legs' call statuses, as reservation_calls holds them. */
    legs: { attempt: "idle", callback: "none", reminder: "idle" } as Record<string, string>,
    /** Tables whose reads answer an error (MESITA-6188). */
    failReads: new Set<string>(),
  };
  /** Holds every write until this many ticket reads happened (two engines
   *  that both read before either writes). */
  let barrier = 0;
  let release: () => void = () => {};
  let barrierOpen = Promise.resolve();
  const view = () => db.stale ?? { row: db.row, notice: db.notice };
  const ticketRow = () => {
    const v = view();
    // The select aliases the ticket's status column back to `state`.
    return { ...v.row, state: v.row.status, consumer: { full_name: "Ana", first_name: "Ana", last_name: null, phone: "+525500000000" } };
  };
  const callRows = () =>
    (["attempt", "callback", "notice", "reminder"] as const).map((kind) => ({
      reservation_id: "t1",
      kind,
      ...(kind === "notice" ? view().notice : { subkind: null, status: "none", attempts: 0, next_at: null, conversation_id: null, note: null }),
      planned: 0,
      last_at: null,
      log: [],
      updated_at: "2026-12-05T10:00:00.000Z",
    }));
  const actual = (g: SqlGuard): unknown =>
    g.t === "row"
      ? db.row[g.c] ?? null
      : g.t === "notice"
      ? (db.notice as Record<string, unknown>)[g.c] ?? null
      : g.c === "status"
      ? db.legs[g.t] ?? null
      : null;
  const holds = (g: SqlGuard) => {
    const v = actual(g);
    const list = Array.isArray(g.v) ? g.v : [];
    switch (g.op) {
      case "eq":
        return JSON.stringify(v) === JSON.stringify(g.v);
      case "neq":
        return JSON.stringify(v) !== JSON.stringify(g.v);
      case "in":
        return list.includes(v);
      case "not_in":
        return !list.includes(v);
      default:
        throw new Error(`guard op ${g.op} not faked`);
    }
  };
  const admin = {
    from(table: string) {
      let single = false;
      // deno-lint-ignore no-explicit-any
      const q: any = new Proxy({}, {
        get(_t, prop) {
          if (prop === "then") {
            return (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
              if (table === "reservations") {
                db.reads++;
                if (db.reads >= barrier) release();
              }
              const data = table === "reservations"
                ? (single ? ticketRow() : [ticketRow()])
                : table === "reservation_calls"
                ? callRows()
                : table === "places"
                ? (single ? { id: "p1", name: "Casa", photos: null, reservation_target: null, state: "active", closed_at: null, hours: null, timezone: "America/Mexico_City", lng: -99.1, ...place } : [])
                : table === "app_config"
                ? (single ? { reservations_config: { testCall: { enabled: false } }, agents_config: null } : [])
                : (single ? null : []);
              if (db.failReads.has(table)) return Promise.resolve({ data: null, error: { message: `${table} read failed` } }).then(ok, bad);
              return Promise.resolve({ data, error: null }).then(ok, bad);
            };
          }
          if (prop === "maybeSingle" || prop === "single") {
            return () => {
              single = true;
              return q;
            };
          }
          return () => q;
        },
      });
      return q;
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      if (fn === "reservation_call_counter_bump") return { data: 1, error: null };
      if (fn === "reservation_call_counter_release") return { data: 0, error: null };
      if (fn !== "reservation_write") return { data: null, error: { message: `${fn} not faked` } };
      await barrierOpen;
      const ok = (args.p_guards as SqlGuard[]).every(holds);
      if (ok) {
        db.writes++;
        Object.assign(db.row, args.p_row as Row);
        const notice = (args.p_calls as Record<string, Row>).notice;
        if (notice) {
          if (notice.status === "running") db.claims++;
          Object.assign(db.notice, notice);
        }
      }
      return { data: ok, error: null };
    },
  } as unknown as SupabaseClient;
  const holdWritesUntilReads = (n: number) => {
    barrier = n;
    barrierOpen = new Promise((r) => (release = r));
  };
  return { admin, db, holdWritesUntilReads };
}

/** Runs the engine with a calling key, no network, and every background task
 *  (the leg runner, the guest nudges) awaited before it answers. */
async function withEngine<T>(
  run: (outbound: string[]) => Promise<T>,
  answer: (url: string, body: string) => Response = () => new Response(JSON.stringify({ error: "offline" }), { status: 500 }),
): Promise<T> {
  const outbound: string[] = [];
  const bg: Promise<unknown>[] = [];
  const g = globalThis as unknown as { EdgeRuntime?: unknown };
  const realRuntime = g.EdgeRuntime;
  const realFetch = globalThis.fetch;
  const realKey = Deno.env.get("ELEVENLABS_KEY");
  Deno.env.set("ELEVENLABS_KEY", "sk_test_only");
  g.EdgeRuntime = { waitUntil: (p: Promise<unknown>) => bg.push(p) };
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    outbound.push(url);
    return Promise.resolve(answer(url, typeof init?.body === "string" ? init.body : ""));
  }) as typeof fetch;
  try {
    const out = await run(outbound);
    while (bg.length) await Promise.allSettled(bg.splice(0));
    await guestTellsSettled();
    return out;
  } finally {
    globalThis.fetch = realFetch;
    g.EdgeRuntime = realRuntime;
    if (realKey === undefined) Deno.env.delete("ELEVENLABS_KEY");
    else Deno.env.set("ELEVENLABS_KEY", realKey);
  }
}

const launch = async (admin: SupabaseClient) => await (await launchReservationCall(admin, "t1", "cancel_notice")).json();

/** A confirmed table whose kept-table notice the engine claimed; its worker
 *  died before the call was placed, and the guest cancelled meanwhile: the
 *  cancel could not arm its notice (one was claimed). Then the reaper put the
 *  claim back. */
function putBackKeptTable(kind = "change_declined", row: Row = {}) {
  const t = fakeDb(
    { status: "cancelled", cancelled_by: "consumer", outage_retries: 3, ...row },
    { subkind: kind, status: "running", attempts: 2 },
  );
  const flat = { notice_state: t.db.notice.status, notice_conversation_id: null, claimed_at: null, attempts_state: "cancelled" };
  assert(reaperTakes(flat));
  const rule = REAP_UNPLACED.find((r) => r.leg === "notice")!;
  assertEquals(rule.patch.notice_state, "scheduled");
  t.db.notice.status = "scheduled";
  return t;
}

Deno.test("a guest who cancels while the kept-table notice is claimed but not placed leaves the place told about the cancel (MESITA-5927)", async () => {
  const t = putBackKeptTable();
  const res = await withEngine(() => launch(t.admin));
  // The engine turns it into the cancel BEFORE its gate: a gate that read
  // the kept-table notice on a cancelled ticket would skip it as moot.
  assertEquals(res.started, true);
  assertEquals(t.db.notice.subkind, "place_cancel");
  assertEquals(t.db.claims, 1);
  // A fresh ladder and a full outage budget (MESITA-5945).
  assertEquals(t.db.row.outage_retries, 0);
});

Deno.test("a pick's notice put back on a ticket cancelled meanwhile rings the cancel and frees every held time (MESITA-5927, MESITA-5945)", async () => {
  const t = putBackKeptTable("offer_taken");
  const res = await withEngine(() => launch(t.admin));
  assertEquals(res.started, true);
  assertEquals(t.db.notice.subkind, "place_cancel");
  // counter_offer with no move: the engine speaks offer_release, every offer.
  assertEquals(t.db.row.reported_verdict, "counter_offer");
});

/** ElevenLabs with the line resolved; the outbound call answers `status`.
 *  Records each outbound call's dynamic variables. */
function platform(status: number, placed: Record<string, unknown>[]) {
  return (url: string, body: string) => {
    if (url.endsWith("/v1/convai/phone-numbers")) {
      return new Response(JSON.stringify([{ phone_number: reservationFromNumber(), phone_number_id: "pn-1" }]), { status: 200 });
    }
    if (url.endsWith("/v1/convai/twilio/outbound-call")) {
      placed.push(JSON.parse(body).conversation_initiation_client_data.dynamic_variables);
      return new Response(JSON.stringify({ detail: "down" }), { status });
    }
    return new Response(JSON.stringify({ error: "offline" }), { status: 500 });
  };
}

Deno.test("a turned cancel notice on a spent outage budget survives its first platform failure (MESITA-5945)", async () => {
  const t = putBackKeptTable("change_declined", { outage_retries: OUTAGE_MAX_RETRIES });
  const placed: Record<string, unknown>[] = [];
  const res = await withEngine(() => launch(t.admin), platform(503, placed));
  assertEquals(res.started, true);
  assertEquals(placed.length, 1);
  // Parked on the outage clock with the first retry, never failed.
  assertEquals(t.db.notice.status, "scheduled");
  assertEquals(t.db.row.outage_retries, 1);
});

/** A confirmed table whose booking run spent the whole outage budget, then
 *  one live-table notice armed by its own patch, as the write lands it: the
 *  notice_* fields on the notice call, the rest on the ticket. */
function armedOnSpentBudget(patch: Record<string, unknown>) {
  const t = fakeDb({ status: "confirmed", outage_retries: OUTAGE_MAX_RETRIES }, {});
  const { notice_kind, notice_state, notice_attempts, notice_next_at, ...row } = patch;
  Object.assign(t.db.row, row);
  Object.assign(t.db.notice, {
    subkind: notice_kind,
    status: notice_state,
    attempts: notice_attempts,
    next_at: notice_next_at,
  });
  return t;
}

for (
  const [kind, patch] of [
    ["change_declined", () => keepOriginalPatch("declined", "none", new Date())],
    ["offer_taken", () => offerTakenNoticePatch()],
  ] as const
) {
  Deno.test(`the ${kind} notice armed on a spent outage budget survives its first platform failure (MESITA-5947)`, async () => {
    const t = armedOnSpentBudget(patch());
    assertEquals(t.db.notice.subkind, kind);
    const placed: Record<string, unknown>[] = [];
    const res = await withEngine(() => launch(t.admin), platform(503, placed));
    assertEquals(res.started, true);
    assertEquals(placed.length, 1);
    assertEquals(placed[0].call_context, kind);
    // Parked on the outage clock with the first retry, never failed.
    assertEquals(t.db.notice.status, "scheduled");
    assertEquals(t.db.row.outage_retries, 1);
  });
}

Deno.test("a turned pick's notice rings offer_release with every held time on its first call (MESITA-5945)", async () => {
  const offers = [{ time: "20:00" }, { time: "21:30" }];
  const t = putBackKeptTable("offer_taken", { alternatives: offers });
  const placed: Record<string, unknown>[] = [];
  const res = await withEngine(() => launch(t.admin), platform(503, placed));
  assertEquals(res.started, true);
  assertEquals(placed.length, 1);
  assertEquals(placed[0].call_context, "offer_release");
  assert(String(placed[0].venue_alternatives).includes("20:00"), String(placed[0].venue_alternatives));
  assert(String(placed[0].venue_alternatives).includes("21:30"), String(placed[0].venue_alternatives));
});

Deno.test("a place that calls the table off while the kept-table notice is claimed rings no one: Mesita calls no guest (MESITA-5927, MESITA-7235)", async () => {
  const t = putBackKeptTable("change_declined", { cancelled_by: "business" });
  const placed: Record<string, unknown>[] = [];
  const res = await withEngine(() => launch(t.admin), platform(200, placed));
  assertEquals(res.skipped, NO_GUEST_CALLS);
  assertEquals(placed.length, 0);
  // Closed, so the minute sweep stops waking it.
  assertEquals(t.db.notice.subkind, "guest_cancel");
  assertEquals(t.db.notice.status, "skipped");
});

Deno.test("two engines woken at once on the put-back notice ring one cancel call (MESITA-5927)", async () => {
  const t = putBackKeptTable();
  t.holdWritesUntilReads(2);
  const both = await withEngine(() => Promise.all([launch(t.admin), launch(t.admin)]));
  assertEquals(both.filter((r) => r.started === true).length, 1);
  assertEquals(t.db.claims, 1);
  assertEquals(t.db.notice.subkind, "place_cancel");
});

Deno.test("an engine that read the notice waiting, while another already dials it, turns nothing: only the notice_state guard stops it (MESITA-5945)", async () => {
  // Live: the kept-table notice is on the line (its outcome arms the cancel,
  // MESITA-5925). The engine read it before that claim: same ticket state,
  // same notice kind, so the turn's equality match holds; only its
  // notice_state guard tells the notice is no longer waiting.
  const t = fakeDb({ status: "cancelled", cancelled_by: "consumer" }, { subkind: "change_declined", status: "running", attempts: 1 });
  t.db.stale = { row: { ...t.db.row }, notice: { ...t.db.notice, status: "scheduled" } };
  const before = structuredClone({ row: t.db.row, notice: t.db.notice });
  const res = await withEngine(() => launch(t.admin));
  assertEquals(res.skipped, "notice changed meanwhile");
  assertEquals({ row: t.db.row, notice: t.db.notice }, before);
  assertEquals(t.db.claims, 0);
});

Deno.test("a release owed after a wrong number is not dialled to that number and shows in Needs attention (MESITA-5945)", async () => {
  const t = fakeDb(
    { status: "unresolved", reported_verdict: "wrong_number", modification_of: FUTURE },
    { subkind: "place_cancel", status: "pending" },
  );
  const res = await withEngine(async (outbound) => ({ body: await launch(t.admin), outbound }));
  assert(String(res.body.skipped).includes("wrong number"));
  // Needs attention reads a failed notice (Admin › Logs).
  assertEquals(t.db.notice.status, "failed");
  assert(String(t.db.notice.note).includes("needs attention"));
  assertEquals(t.db.claims, 0);
  assertEquals(t.db.row.run_id, "run-0");
  assertEquals(res.outbound.filter((u) => u.includes("elevenlabs")).length, 0);
});

Deno.test("a release after a wrong number rings the place's number once it changed (MESITA-5945)", async () => {
  const t = fakeDb(
    { status: "unresolved", reported_verdict: "wrong_number", modification_of: FUTURE },
    { subkind: "place_cancel", status: "pending" },
    { phone: "+525598765432" },
  );
  const res = await withEngine(() => launch(t.admin));
  assertEquals(res.started, true);
  assertEquals(t.db.claims, 1);
});

Deno.test("wrongLineStop: only a place release after a wrong number, to the same number however spelled", () => {
  const r = { notice_kind: "place_cancel", reported_verdict: "wrong_number", place_phone: "+52 55 1234 5678" };
  assert(wrongLineStop(r, "5512345678"));
  assertEquals(wrongLineStop(r, "+525598765432"), null);
  assertEquals(wrongLineStop({ ...r, reported_verdict: "declined" }, "5512345678"), null);
  assertEquals(wrongLineStop({ ...r, notice_kind: "guest_cancel" }, "5512345678"), null);
  // No pinned number to compare: the release is not rung blind.
  assert(wrongLineStop({ ...r, place_phone: null }, "5512345678"));
});

// MESITA-6188: a failed read is not an answer. The engine dials and writes
// nothing on it, so the cron wakes the errand again.
Deno.test("a failed config read dials nothing and writes nothing: the seeds never stand in for what Admin saved (MESITA-6188)", async () => {
  const t = fakeDb({ status: "cancelled", cancelled_by: "consumer" }, { subkind: "place_cancel", status: "scheduled", attempts: 0 });
  t.db.failReads.add("app_config");
  const res = await withEngine(async (outbound) => {
    const r = await launchReservationCall(t.admin, "t1", "cancel_notice");
    return { status: r.status, outbound };
  });
  assertEquals(res.status, 503);
  assertEquals(res.outbound, []);
  assertEquals(t.db.writes, 0);
  assertEquals(t.db.notice.status, "scheduled");
});

Deno.test("a failed place read is not 'no number': 500, nothing written, nothing dialled (MESITA-6188)", async () => {
  const t = fakeDb({ status: "cancelled", cancelled_by: "consumer" }, { subkind: "place_cancel", status: "scheduled", attempts: 0 });
  t.db.failReads.add("places");
  const res = await withEngine(async (outbound) => {
    const r = await launchReservationCall(t.admin, "t1", "cancel_notice");
    return { status: r.status, outbound };
  });
  assertEquals(res.status, 500);
  assertEquals(res.outbound, []);
  assertEquals(t.db.writes, 0);
  assertEquals(t.db.notice.status, "scheduled");
});

Deno.test("a notice never claims while another leg of the ticket is on the line: the shared run_id is not rotated (MESITA-6188)", async () => {
  const t = fakeDb({ status: "cancelled", cancelled_by: "consumer" }, { subkind: "place_cancel", status: "scheduled", attempts: 0 });
  t.db.legs.callback = "calling";
  const body = await withEngine(async () => await (await launchReservationCall(t.admin, "t1", "cancel_notice")).json());
  assertEquals(t.db.claims, 0);
  assertEquals(t.db.row.run_id, "run-0");
  assertEquals(t.db.notice.status, "scheduled");
  assert(String(body.skipped).includes("claimed"));
});

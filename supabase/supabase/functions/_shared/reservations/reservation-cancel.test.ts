// _shared/reservations/reservation-cancel.test.ts
//
// MESITA-5919: a cancel ends only a live table, once. Every door (the app,
// a2 for the guest; a3 for the place) runs against one in-memory ticket
// whose reservation_write judges the guards as the SQL does, under one
// "lock"; fetch is stubbed so a notice call (the internal engine hop) and a
// push are counted, never sent.

import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { cancelAsGuest, cancelGate, cancelTicket } from "./agent-tools.ts";
import { cancelForPlaceLine } from "./place-lane.ts";
import { guestTellsSettled } from "./reservation-doc.ts";
import type { SqlGuard } from "./reservation-split.ts";

const PLACE_PHONE = "+525512345678";
const CODE = "48213907";
const FUTURE = new Date(Date.now() + 2 * 86_400_000).toISOString();
const PAST = new Date(Date.now() - 2 * 3_600_000).toISOString();

type Db = {
  state: string;
  reserved_at: string;
  notice: { subkind: string | null; status: string; attempts: number };
};

/** One ticket, its notice row, and every side effect a cancel can have. */
function fakeTicket(init: Partial<Omit<Db, "notice">> & { notice?: Partial<Db["notice"]> } = {}) {
  const db: Db = {
    state: init.state ?? "confirmed",
    reserved_at: init.reserved_at ?? FUTURE,
    notice: { subkind: null, status: "none", attempts: 0, ...init.notice },
  };
  const notifications: unknown[] = [];
  let writes = 0;
  /** reservation_write's guard reading: row columns and the notice leg. */
  const actual = (g: SqlGuard): unknown => {
    if (g.t === "row") return g.c === "status" ? db.state : null;
    if (g.t === "notice") return (db.notice as Record<string, unknown>)[g.c] ?? null;
    return null;
  };
  const holds = (g: SqlGuard) => {
    const v = actual(g);
    const list = Array.isArray(g.v) ? g.v : [];
    switch (g.op) {
      case "eq":
        return JSON.stringify(v) === JSON.stringify(g.v);
      case "in":
        return list.includes(v);
      case "not_in":
        return !list.includes(v);
      default:
        throw new Error(`guard op ${g.op} not faked`);
    }
  };
  const ticketRow = () => ({
    id: "t1",
    run_id: "run-1",
    reference_code: CODE,
    reserved_at: db.reserved_at,
    party_size: 2,
    state: db.state,
    notes: null,
    is_test: false,
    place_id: "p1",
    consumer_id: "guest-1",
    reported_verdict: null,
    reported_time: null,
    alternatives: null,
    consumer_confirmed_at: null,
    negotiation_rounds: 0,
    guest_first_name: "Ana",
    guest_last_name: null,
    time_window_minutes: null,
    modification_of: null,
    attempts_state: "answered",
    consumer: { full_name: "Ana", first_name: "Ana", last_name: null, phone: "+525500000000" },
  });
  const callRows = () =>
    (["attempt", "notice"] as const).map((kind) => ({
      reservation_id: "t1",
      kind,
      subkind: kind === "notice" ? db.notice.subkind : null,
      status: kind === "notice" ? db.notice.status : "none",
      attempts: kind === "notice" ? db.notice.attempts : 0,
      planned: 0,
      next_at: null,
      last_at: null,
      conversation_id: null,
      log: [],
      note: null,
      updated_at: "2026-12-05T10:00:00.000Z",
    }));
  const admin = {
    from(table: string) {
      let single = false;
      // deno-lint-ignore no-explicit-any
      const q: any = new Proxy({}, {
        get(_t, prop) {
          if (prop === "then") {
            return (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
              const data = table === "reservations"
                ? (single ? ticketRow() : [ticketRow()])
                : table === "reservation_calls"
                ? callRows()
                : table === "places"
                ? (single
                  ? { id: "p1", name: "Casa", photos: null, phone: PLACE_PHONE, reservation_target: null }
                  : [])
                : (single ? null : []);
              return Promise.resolve({ data, error: null }).then(ok, bad);
            };
          }
          if (prop === "maybeSingle" || prop === "single") {
            return () => {
              single = true;
              return q;
            };
          }
          if (prop === "insert") {
            return (row: unknown) => {
              if (table === "consumer_notifications") notifications.push(row);
              return q;
            };
          }
          return () => q;
        },
      });
      return q;
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      if (fn !== "reservation_write") return { data: null, error: { message: fn } };
      // Both cancels read before either writes: the race the guard closes.
      await new Promise((r) => setTimeout(r, 0));
      writes++;
      const ok = (args.p_guards as SqlGuard[]).every(holds);
      if (ok) {
        const row = args.p_row as Record<string, unknown>;
        if ("status" in row) db.state = String(row.status);
        const notice = (args.p_calls as Record<string, Record<string, unknown>>).notice;
        if (notice) {
          if ("status" in notice) db.notice.status = String(notice.status);
          if ("subkind" in notice) db.notice.subkind = notice.subkind as string | null;
          if ("attempts" in notice) db.notice.attempts = Number(notice.attempts);
        }
      }
      return { data: ok, error: null };
    },
  } as unknown as SupabaseClient;
  return { admin, db, notifications, writes: () => writes };
}

const ENV = { url: "https://fake.supabase.co", serviceKey: "service" } as unknown as EFEnv;

/** Counts the engine hops (one per notice call) and anything else fetched. */
async function withFetch<T>(run: (hops: string[]) => Promise<T>): Promise<T> {
  const hops: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = ((input: string | URL | Request) => {
    hops.push(String(input instanceof Request ? input.url : input));
    return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
  }) as typeof fetch;
  try {
    const out = await run(hops);
    await guestTellsSettled();
    return out;
  } finally {
    globalThis.fetch = real;
  }
}

const engineHops = (hops: string[]) => hops.filter((u) => u.endsWith("/internal-reservation-call-place"));

Deno.test("cancelGate: only a live, future table goes on to the write", () => {
  const now = Date.now();
  assertEquals(cancelGate("pending", FUTURE, now), null);
  assertEquals(cancelGate("confirmed", FUTURE, now), null);
  assertEquals(cancelGate("cancelled", FUTURE, now), { kind: "already" });
  for (const state of ["declined", "unreachable", "unresolved"]) {
    assertEquals(cancelGate(state, FUTURE, now)?.kind, "refused", state);
  }
  const past = cancelGate("confirmed", PAST, now);
  assert(past?.kind === "refused" && past.code === "passed");
});

for (const state of ["declined", "unreachable", "unresolved"]) {
  Deno.test(`place cancel: a ${state} ticket is refused — no notification, no push, no a2 call`, async () => {
    const t = fakeTicket({ state });
    const res = await withFetch(async (hops) => {
      const r = await cancelForPlaceLine({ env: ENV, admin: t.admin }, { caller_phone: PLACE_PHONE, reference_code: CODE });
      return { r, hops };
    });
    assertEquals(res.r.status, 409);
    assertEquals((await res.r.json()).code, "final");
    assertEquals(t.db.state, state);
    assertEquals(t.db.notice.status, "none");
    assertEquals(t.notifications.length, 0);
    assertEquals(res.hops.length, 0, "no push, no engine hop");
    assertEquals(t.writes(), 0);
  });
}

Deno.test("place cancel: a table whose time has passed is refused (a no-show, not a cancel)", async () => {
  const t = fakeTicket({ state: "confirmed", reserved_at: PAST });
  const res = await withFetch(async (hops) => ({
    r: await cancelForPlaceLine({ env: ENV, admin: t.admin }, { caller_phone: PLACE_PHONE, reference_code: CODE }),
    hops,
  }));
  assertEquals(res.r.status, 409);
  assertEquals((await res.r.json()).code, "passed");
  assertEquals(t.db.state, "confirmed");
  assertEquals(t.notifications.length, 0);
  assertEquals(res.hops.length, 0);
});

Deno.test("place cancel: a live table is cancelled, the guest told once and never rung (MESITA-7235)", async () => {
  const t = fakeTicket({ state: "confirmed" });
  const res = await withFetch(async (hops) => ({
    r: await cancelForPlaceLine({ env: ENV, admin: t.admin }, { caller_phone: PLACE_PHONE, reference_code: CODE }),
    hops,
  }));
  assertEquals(res.r.status, 200);
  assertEquals(t.db.state, "cancelled");
  assertEquals(t.db.notice.status, "none");
  assertEquals(t.notifications.length, 1);
  assertEquals(engineHops(res.hops).length, 0);
});

for (const state of ["declined", "unreachable", "unresolved"]) {
  Deno.test(`guest cancel: a ${state} ticket is refused, nothing written or rung`, async () => {
    const t = fakeTicket({ state });
    const res = await withFetch(async (hops) => ({
      r: await cancelAsGuest(t.admin, ENV, "test", { id: "t1", state, reserved_at: FUTURE, modification_of: "x" }, ""),
      hops,
    }));
    assertEquals(res.r.kind, "refused");
    assertEquals(t.db.state, state);
    assertEquals(t.db.notice.status, "none");
    assertEquals(t.writes(), 0);
    assertEquals(res.hops.length, 0);
  });
}

Deno.test("guest cancel: a ticket that ended between the read and the write is refused by the write", async () => {
  // The door read it confirmed; the place's decline landed first.
  const t = fakeTicket({ state: "declined" });
  const res = await withFetch(async (hops) => ({
    r: await cancelAsGuest(t.admin, ENV, "test", { id: "t1", state: "confirmed", reserved_at: FUTURE }, ""),
    hops,
  }));
  assertEquals(res.r.kind, "refused");
  assertEquals(t.db.state, "declined");
  assertEquals(t.db.notice.status, "none");
  assertEquals(res.hops.length, 0);
});

Deno.test("two cancels at once (the guest in the app, the place on a3): one lands, at most one notice call", async () => {
  const t = fakeTicket({ state: "confirmed" });
  const res = await withFetch(async (hops) => {
    const [guest, place] = await Promise.all([
      cancelAsGuest(t.admin, ENV, "consumer-reservation-cancel", { id: "t1", state: "confirmed", reserved_at: FUTURE }, ""),
      cancelForPlaceLine({ env: ENV, admin: t.admin }, { caller_phone: PLACE_PHONE, reference_code: CODE }),
    ]);
    return { guest, place: await place.json(), hops };
  });
  assertEquals(t.db.state, "cancelled");
  const guestWon = res.guest.kind === "cancelled";
  const placeWon = res.place.cancelled === true;
  assert(guestWon !== placeWon, "exactly one cancel lands");
  if (guestWon) assertEquals(res.place.already, true);
  else assertEquals(res.guest.kind, "already");
  // The guest's cancel arms the place's notice once and rings it once; a
  // place's own cancel owes no call (MESITA-7295).
  assertEquals(t.db.notice.attempts, 0);
  if (guestWon) assertEquals(t.db.notice.subkind, "place_cancel");
  assertEquals(engineHops(res.hops).length, guestWon ? 1 : 0);
  // The place's Me › Notifications row only when the place's cancel landed.
  assertEquals(t.notifications.length, placeWon ? 1 : 0);
});

Deno.test("two guest cancels at once: one notice call", async () => {
  const t = fakeTicket({ state: "confirmed" });
  const res = await withFetch(async (hops) => {
    const both = await Promise.all([1, 2].map(() =>
      cancelAsGuest(t.admin, ENV, "test", { id: "t1", state: "confirmed", reserved_at: FUTURE }, "")
    ));
    return { kinds: both.map((b) => b.kind).sort(), hops };
  });
  assertEquals(res.kinds, ["already", "cancelled"]);
  assertEquals(engineHops(res.hops).length, 1);
});

Deno.test("a cancel while a notice is dialing lands but never re-arms it", async () => {
  // The kept-table notice is on the line to the place right now.
  const t = fakeTicket({ state: "confirmed", notice: { subkind: "change_declined", status: "running", attempts: 1 } });
  const res = await withFetch(async (hops) => ({
    r: await cancelAsGuest(t.admin, ENV, "test", { id: "t1", state: "confirmed", reserved_at: FUTURE }, ""),
    hops,
  }));
  assertEquals(res.r, { kind: "cancelled", noticeArmed: false });
  assertEquals(t.db.state, "cancelled");
  assertEquals(t.db.notice, { subkind: "change_declined", status: "running", attempts: 1 });
  assertEquals(engineHops(res.hops).length, 0);
});

Deno.test("a cancel replaces a parked kept-table notice, which the engine would skip as moot", async () => {
  const t = fakeTicket({ state: "confirmed", notice: { subkind: "change_declined", status: "scheduled", attempts: 1 } });
  const res = await withFetch(async (hops) => ({
    r: await cancelTicket(t.admin, "t1", "consumer", "", "place_cancel"),
    hops,
  }));
  assertEquals(res.r, { kind: "cancelled", noticeArmed: true });
  assertEquals(t.db.notice, { subkind: "place_cancel", status: "pending", attempts: 0 });
});

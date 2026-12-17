// MESITA-5944: taking one of the place's offered times answers right when the
// compare-and-swap loses (reservation state is a data-loss class). In the app
// a second tap on the time the first tap confirmed reads as done, and only a
// released offer reads as gone. Both cases run the real door against a fake database whose
// reservation_write finds its guards no longer hold.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import type { OpenRequest } from "../core/request.ts";
import { lostRace } from "./reservation-doc.ts";
import { PLACE_CLOSED_CODE } from "./reservation-hours.ts";
import {
  ALREADY_CONFIRMED_CODE,
  answerReservation,
  type AnswerTicket,
  OFFERS_GONE_CODE,
} from "./reservation-answer.ts";

// Two days ahead (an offer in the past is refused): 19:00 in CDMX the evening
// before D, the place offered 20:00 that night.
const D = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
const DAY_BEFORE = new Date(Date.parse(`${D}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const RESERVED_AT = `${D}T01:00:00.000Z`;
// 20:00 in CDMX: the offered time.
const OFFER_AT = `${D}T02:00:00.000Z`;
const ZONE = "America/Mexico_City";

/** One ticket the reads return; the write's guards fail (another writer got
 *  there first) and, when given, `after` is the ticket the re-read finds. */
function fakeAdmin(ticket: Record<string, unknown>, after?: Record<string, unknown>) {
  let wrote = false;
  const rpcs: string[] = [];
  const admin = {
    from(table: string) {
      let one = false;
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select: () => q,
        eq: () => q,
        in: () => q,
        maybeSingle: () => {
          one = true;
          return q;
        },
        single: () => {
          one = true;
          return q;
        },
        then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
          const row = table === "reservations"
            ? structuredClone(wrote && after ? after : ticket)
            : table === "places"
            ? { timezone: ZONE }
            : null;
          return Promise.resolve({ data: one ? row : [], error: null }).then(ok, bad);
        },
      };
      return q;
    },
    rpc(fn: string) {
      rpcs.push(fn);
      wrote = true;
      // reservation_write: the guards did not hold, nothing applied.
      return Promise.resolve({ data: false, error: null });
    },
  };
  return { admin: admin as unknown as SupabaseClient, rpcs };
}

Deno.test("lostRace reads the write door's PGRST116 and a null row as a lost race", () => {
  assertEquals(lostRace({ ok: false, error: "no row", code: "PGRST116" }), true);
  assertEquals(lostRace({ ok: true, row: null }), true);
  assertEquals(lostRace({ ok: true, row: { id: "t1" } }), false);
  assertEquals(lostRace({ ok: false, error: "boom" }), false);
});

function appTicket(over: Partial<AnswerTicket> = {}): AnswerTicket {
  return {
    id: "t1",
    state: "pending",
    reserved_at: RESERVED_AT,
    alternatives: [{ time: "20:00" }],
    consumer_confirmed_at: null,
    consumer_id: "c1",
    is_test: false,
    place_id: "p1",
    consumer_notify: "app",
    party_size: 2,
    notice_state: null,
    change_state: "none",
    change_reserved_at: null,
    change_party_size: null,
    change_expires_at: null,
    ...over,
  };
}

const ENV = {} as EFEnv;

function ctx(admin: SupabaseClient): OpenRequest {
  return { admin, env: ENV } as unknown as OpenRequest;
}

Deno.test("app: a second tap after the first confirmed reads as already confirmed", async () => {
  const done = appTicket({ state: "confirmed", reserved_at: OFFER_AT });
  const { admin, rpcs } = fakeAdmin({ ...done });
  const res = await answerReservation(ctx(admin), "c1", { reservation_id: "t1", new_date: DAY_BEFORE, new_time: "20:00" }, done);
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, ALREADY_CONFIRMED_CODE);
  assertEquals(rpcs, []);
});

Deno.test("app: two taps in flight, the loser finds the winner's table and reads it as confirmed", async () => {
  const t = appTicket();
  const { admin } = fakeAdmin({ ...t }, { ...t, state: "confirmed", reserved_at: OFFER_AT });
  const res = await answerReservation(ctx(admin), "c1", { reservation_id: "t1", new_time: "20:00" }, t);
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, ALREADY_CONFIRMED_CODE);
});

Deno.test("app: a pick that lands after the offers were released reads as gone", async () => {
  const t = appTicket();
  const { admin } = fakeAdmin({ ...t }, { ...t, state: "unresolved" });
  const res = await answerReservation(ctx(admin), "c1", { reservation_id: "t1", new_time: "20:00" }, t);
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, OFFERS_GONE_CODE);
});

Deno.test("app: a confirmed table asked for another time is still refused", async () => {
  const done = appTicket({ state: "confirmed", reserved_at: OFFER_AT });
  const { admin } = fakeAdmin({ ...done });
  const res = await answerReservation(ctx(admin), "c1", { reservation_id: "t1", new_time: "21:00" }, done);
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, undefined);
});

// MESITA-6605: an offer in the 00:00-06:00 ban, stored before the report
// filtered them, is refused at the pick and never confirmed.
Deno.test("app: a picked offer at 00:30 is refused, nothing written", async () => {
  const t = appTicket({ alternatives: [{ time: "00:30", date: D }] });
  const { admin, rpcs } = fakeAdmin({ ...t });
  const res = await answerReservation(ctx(admin), "c1", { reservation_id: "t1", new_date: D, new_time: "00:30" }, t);
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, PLACE_CLOSED_CODE);
  assertEquals(rpcs, []);
});

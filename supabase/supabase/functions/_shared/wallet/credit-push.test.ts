// MESITA-5757: each credit row produces one push when its switch is on and
// none when it is off; the push never carries an amount.

import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import type { Post } from "../notifications/push.ts";
import {
  bonusReadyCatchUp,
  creditArrivedCatchUp,
  creditPushMessage,
  sendBonusReadyPushes,
  sendCreditArrivedPush,
} from "./credit-push.ts";

const GUEST = "00000000-0000-4000-8000-0000000a5757";
const PLACE = "00000000-0000-4000-8000-000000015757";
const PURCHASE = "00000000-0000-4000-8000-0000000d5757";
const ROW = "00000000-0000-4000-8000-0000000c5757";
const BONUS_ROW = "00000000-0000-4000-8000-0000000b5757";

type State = {
  switches: Record<string, boolean>;
  tokens: string[];
  rows: Map<string, Record<string, unknown>>;
  sent: Set<string>;
  claims: { notification: string; eventType: string; subject: string }[];
  reads: string[];
};

function newState(switches: Record<string, boolean> = {}): State {
  return {
    switches,
    tokens: ["ExponentPushToken[x]"],
    rows: new Map([[ROW, { key: PURCHASE, place_id: PLACE, place_name: "Arrival Probe", amount_cents: 100000 }]]),
    sent: new Set(),
    claims: [],
    reads: [],
  };
}

/** The tables and the claim the one sender touches, as the database answers. */
function fakeAdmin(state: State): SupabaseClient {
  const admin = {
    rpc: (fn: string, args: { p_notification_id: string; p_event_type: string; p_subject_id: string }) => {
      if (fn !== "consumer_push_event_claim") throw new Error(`unexpected rpc ${fn}`);
      if (state.sent.has(args.p_notification_id)) return Promise.resolve({ data: false, error: null });
      state.claims.push({ notification: args.p_notification_id, eventType: args.p_event_type, subject: args.p_subject_id });
      return Promise.resolve({ data: true, error: null });
    },
    from: (table: string) => {
      state.reads.push(table);
      if (table === "app_config") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: () => Promise.resolve({ data: { notifications_config: state.switches }, error: null }) }),
          }),
        };
      }
      if (table === "consumer_push_tokens") {
        return { select: () => ({ eq: () => Promise.resolve({ data: state.tokens.map((token) => ({ token })), error: null }) }) };
      }
      if (table === "consumer_push_sends") {
        return {
          update: (patch: { sent_at?: string }) => ({
            eq: (_column: string, id: string) => {
              if (patch.sent_at) state.sent.add(id);
              return Promise.resolve({ error: null });
            },
          }),
        };
      }
      if (table === "consumer_notifications") {
        return {
          select: () => ({
            eq: (_column: string, id: string) => ({
              maybeSingle: () => {
                const payload = state.rows.get(id);
                return Promise.resolve({ data: payload ? { payload } : null, error: null });
              },
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
  return admin as unknown as SupabaseClient;
}

function poster() {
  const bodies: string[] = [];
  const post: Post = (_url, init) => {
    bodies.push(init.body);
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [{ status: "ok" }] }) });
  };
  return { post, bodies };
}

const CREDITED = { ok: true, outcome: "credited", notification_id: ROW, consumer_id: GUEST, place_id: PLACE };

Deno.test("credit arrived: one push with the place, no amount; a second settler's call sends nothing", async () => {
  const state = newState();
  const admin = fakeAdmin(state);
  const { post, bodies } = poster();
  await sendCreditArrivedPush(admin, CREDITED, post);
  await sendCreditArrivedPush(admin, CREDITED, post);
  assertEquals(bodies.length, 1);
  assertEquals(JSON.parse(bodies[0]), [{
    to: "ExponentPushToken[x]",
    title: "Arrival Probe",
    body: "Your credits are ready to spend.",
    data: { kind: "credit_arrived", place_name: "Arrival Probe" },
  }]);
  assertEquals(state.claims, [{ notification: ROW, eventType: "voucher_principal_credited", subject: PURCHASE }]);
});

Deno.test("credit arrived: its switch off sends nothing and takes no try", async () => {
  const state = newState({ voucher_principal_credited: false });
  const { post, bodies } = poster();
  await sendCreditArrivedPush(fakeAdmin(state), CREDITED, post);
  assertEquals([bodies.length, state.claims.length], [0, 0]);
});

Deno.test("credit arrived: an answer with no notification (already_paid, an older function) reads nothing", async () => {
  const state = newState();
  const { post, bodies } = poster();
  await sendCreditArrivedPush(fakeAdmin(state), { ok: true, outcome: "credited" }, post);
  await sendCreditArrivedPush(fakeAdmin(state), null, post);
  assertEquals([bodies.length, state.reads], [0, []]);
});

Deno.test("bonus ready: each row the tick wrote is one push behind bonus_credited", async () => {
  const state = newState();
  const { post, bodies } = poster();
  const rows = [{ notification_id: BONUS_ROW, consumer_id: GUEST, place_id: PLACE, place_name: "Arrival Probe" }];
  assertEquals(await sendBonusReadyPushes(fakeAdmin(state), rows, post), 1);
  assertEquals(await sendBonusReadyPushes(fakeAdmin(state), rows, post), 1);
  assertEquals(bodies.length, 1, "the claim keeps it to one push");
  assertEquals(JSON.parse(bodies[0])[0].body, "Your bonus is ready to spend.");
  assertEquals(state.claims, [{ notification: BONUS_ROW, eventType: "bonus_credited", subject: PLACE }]);

  const off = newState({ bonus_credited: false });
  const quiet = poster();
  await sendBonusReadyPushes(fakeAdmin(off), rows, quiet.post);
  assertEquals([quiet.bodies.length, off.claims.length], [0, 0]);
});

Deno.test("the push words carry no amount, and a place with no name reads Mesita", () => {
  for (const kind of ["credit_arrived", "credit_ready"] as const) {
    const m = creditPushMessage(kind, null);
    assertEquals(m.title, "Mesita");
    assertEquals(/\d/.test(m.body + JSON.stringify(m.data)), false);
  }
});

Deno.test("catch-up: credit rows are offered newest first behind their switch", async () => {
  const admin = fakeAdmin(newState());
  const rows = [
    { id: ROW, payload: { key: PURCHASE, place_name: "Arrival Probe" }, createdAt: "2026-12-04T10:00:00Z" },
    { id: "not-a-uuid", payload: { key: PURCHASE }, createdAt: "2026-12-04T09:00:00Z" },
  ];
  const on = await creditArrivedCatchUp.pick(admin, GUEST, rows, new Date(), () => true, 5);
  assertEquals(on.map((e) => [e.notificationId, e.eventType, e.subjectId]), [[ROW, "voucher_principal_credited", PURCHASE]]);
  const off = await creditArrivedCatchUp.pick(admin, GUEST, rows, new Date(), (t) => t !== "voucher_principal_credited", 5);
  assertEquals(off, []);
  const bonus = await bonusReadyCatchUp.pick(
    admin,
    GUEST,
    [{ id: BONUS_ROW, payload: { place_id: PLACE }, createdAt: "2026-12-04T10:00:00Z" }],
    new Date(),
    () => true,
    5,
  );
  assertEquals(bonus.map((e) => [e.eventType, e.subjectId]), [["bonus_credited", PLACE]]);
});

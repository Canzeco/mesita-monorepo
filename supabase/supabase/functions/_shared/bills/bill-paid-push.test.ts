// MESITA-5809 (money): a paid bill's row produces one push when the "Bill
// payment completed" switch is on and none when it is off (the row stays);
// the sentence names the amount with its currency (MX$ or US$, never a bare
// $), the push's data never does, and a row with no amount is not pushed.

import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import type { Post } from "../notifications/push.ts";
import { billPaidBy, billPaidCatchUp, billPaidPushMessage, sendBillPaidPush } from "./bill-paid-push.ts";

const GUEST = "00000000-0000-4000-8000-0000000a5809";
const PLACE = "00000000-0000-4000-8000-000000015809";
const BILL = "00000000-0000-4000-8000-0000000b5809";
const ROW = "00000000-0000-4000-8000-0000000c5809";

type State = {
  switches: Record<string, boolean>;
  tokens: string[];
  /** The bill_paid rows SQL wrote, by bill id. */
  rows: Map<string, { id: string; consumer_id: string; payload: Record<string, unknown> }>;
  sent: Set<string>;
  claims: { notification: string; eventType: string; subject: string }[];
};

function newState(switches: Record<string, boolean> = {}): State {
  return {
    switches,
    tokens: ["ExponentPushToken[x]"],
    rows: new Map([[BILL, {
      id: ROW,
      consumer_id: GUEST,
      payload: {
        key: BILL,
        bill_id: BILL,
        place_id: PLACE,
        place_name: "Bill Paid Probe",
        amount_cents: 115000,
        credit_cents: 100000,
        currency: "MXN",
      },
    }]]),
    sent: new Set(),
    claims: [],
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
        const filters: Record<string, string> = {};
        const query = {
          eq: (column: string, value: string) => {
            filters[column] = value;
            return query;
          },
          maybeSingle: () => {
            const row = filters.kind === "bill_paid" ? state.rows.get(filters["payload->>key"]) : undefined;
            return Promise.resolve({ data: row ?? null, error: null });
          },
        };
        return { select: () => query };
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

Deno.test("bill paid: one push with the place and the amount; a second path's call sends nothing", async () => {
  const state = newState();
  const admin = fakeAdmin(state);
  const { post, bodies } = poster();
  await sendBillPaidPush(admin, BILL, post);
  await sendBillPaidPush(admin, BILL, post);
  assertEquals(bodies.length, 1);
  assertEquals(JSON.parse(bodies[0]), [{
    to: "ExponentPushToken[x]",
    title: "Bill Paid Probe",
    body: "MX$1,150 paid.",
    data: { kind: "bill_paid", place_name: "Bill Paid Probe" },
  }]);
  assertEquals(state.claims, [{ notification: ROW, eventType: "bill_payment_completed", subject: BILL }]);
});

Deno.test("bill paid: its switch off sends nothing and takes no try; the row is left as it is", async () => {
  const state = newState({ bill_payment_completed: false });
  const { post, bodies } = poster();
  await sendBillPaidPush(fakeAdmin(state), BILL, post);
  assertEquals([bodies.length, state.claims.length, state.rows.size], [0, 0, 1]);
});

Deno.test("bill paid: a bill with no row (not paid, cancelled) and a bad id send nothing", async () => {
  const state = newState();
  const { post, bodies } = poster();
  await sendBillPaidPush(fakeAdmin(state), "00000000-0000-4000-8000-0000000d5809", post);
  await sendBillPaidPush(fakeAdmin(state), "not-a-bill", post);
  assertEquals([bodies.length, state.claims.length], [0, 0]);
});

Deno.test("bill paid: a row that names no amount is not pushed", async () => {
  const state = newState();
  state.rows.set(BILL, { id: ROW, consumer_id: GUEST, payload: { key: BILL, place_name: "Bill Paid Probe", currency: "MXN" } });
  const { post, bodies } = poster();
  await sendBillPaidPush(fakeAdmin(state), BILL, post);
  assertEquals([bodies.length, state.claims.length], [0, 0]);
});

Deno.test("money: the sentence carries MX$ or US$, never a bare $, in every language; data carries no amount", () => {
  assertEquals(billPaidPushMessage("Bill Paid Probe", { amountCents: 115000, currency: "MXN" }).body, "MX$1,150 paid.");
  assertEquals(billPaidPushMessage("Bill Paid Probe", { amountCents: 2950, currency: "usd" }).body, "US$29.50 paid.");
  assertEquals(billPaidPushMessage("Bill Paid Probe", { amountCents: 115000, currency: "mxn" }, "es-MX").body, "MX$1,150 pagados.");
  assertEquals(billPaidPushMessage("Bill Paid Probe", { amountCents: 2900, currency: "USD" }, "es-MX").body, "US$29 pagados.");
  for (const currency of ["MXN", "USD"]) {
    const m = billPaidPushMessage(null, { amountCents: 115000, currency });
    assertMatch(m.body, /^(MX|US)\$/);
    assertEquals(m.title, "Mesita");
    assertEquals(/\d/.test(JSON.stringify(m.data)), false);
  }
});

Deno.test("billPaidBy: only an answer that paid the bill asks for the push", () => {
  assertEquals(billPaidBy({ ok: true, outcome: "accepted", status: "closed" }), true, "an accept that came second");
  assertEquals(billPaidBy({ ok: true, outcome: "accepted", status: "opening" }), false, "an accept that only holds");
  assertEquals(billPaidBy({ ok: true, outcome: "accepted", status: "due" }), false, "an accept waiting for cash");
  assertEquals(billPaidBy({ ok: true, outcome: "paid", tab_id: BILL }), true, "a receive that pays");
  assertEquals(billPaidBy({ ok: true, outcome: "ready" }), false, "a receive that waits for the guest");
  assertEquals(billPaidBy({ ok: true, outcome: "received", status: "paid" }), true, "cash received");
  assertEquals(billPaidBy({ ok: false, code: "ended" }), false, "a refusal");
});

Deno.test("catch-up: bill_paid rows are offered behind their switch", async () => {
  const admin = fakeAdmin(newState());
  const rows = [
    { id: ROW, payload: { key: BILL, place_name: "Bill Paid Probe", amount_cents: 115000, currency: "MXN" }, createdAt: "2026-12-05T10:00:00Z" },
    { id: "not-a-uuid", payload: { key: BILL, amount_cents: 1000 }, createdAt: "2026-12-05T09:00:00Z" },
  ];
  const on = await billPaidCatchUp.pick(admin, GUEST, rows, new Date(), () => true, 5);
  assertEquals(on.map((e) => [e.notificationId, e.eventType, e.subjectId]), [[ROW, "bill_payment_completed", BILL]]);
  const off = await billPaidCatchUp.pick(admin, GUEST, rows, new Date(), (t) => t !== "bill_payment_completed", 5);
  assertEquals(off, []);
});

// Mesita Wallet hears only about its guest's own places (MESITA-8062): a push
// about any other place would tell the guest of one they never added.

import { assertEquals } from "jsr:@std/assert@1";
import { sendPush } from "./push.ts";

const PLACE = "00000000-0000-4000-8000-00000000000a";
const RESERVATION = "00000000-0000-4000-8000-00000000000b";

type World = { flag?: boolean; kind?: string; payload?: Record<string, unknown>; own?: string[]; apps?: string[]; broken?: boolean };

/** Sends one notice and answers which apps' tokens reached Expo, one entry a request. */
async function reached(w: World): Promise<{ requests: string[][]; claims: number }> {
  let claims = 0;
  const rows: Record<string, unknown> = {
    app_config: { feature_flags: { wallet_push: w.flag ?? true }, notifications_config: {} },
    consumer_notifications: { kind: w.kind ?? "credit_arrived", payload: w.payload ?? { place_id: PLACE } },
    reservations: { place_id: PLACE },
    consumer_push_tokens: (w.apps ?? ["consumer", "wallet", "business"]).map((app) => ({ token: app, locale: null, app })),
  };
  const query = (table: string) => {
    const answer = { data: rows[table] ?? null, error: null };
    const q: Record<string, unknown> = { then: (ok: (a: unknown) => unknown) => Promise.resolve(answer).then(ok) };
    for (const step of ["select", "eq", "update", "delete", "in", "limit", "maybeSingle"]) q[step] = () => q;
    return q;
  };
  const admin = {
    from: query,
    rpc: (fn: string, args: { p_place_id?: string }) => {
      if (fn === "consumer_push_event_claim") {
        claims++;
        return Promise.resolve({ data: true, error: null });
      }
      if (w.broken) return Promise.resolve({ data: null, error: { message: "down" } });
      return Promise.resolve({ data: (w.own ?? [PLACE]).filter((id) => id === args.p_place_id).map((place_id) => ({ place_id })), error: null });
    },
  };
  const requests: string[][] = [];
  const log = console.log;
  console.log = () => {};
  try {
    // deno-lint-ignore no-explicit-any
    await sendPush(admin as any, {
      notificationId: "n1",
      consumerId: "c1",
      eventType: "bonus_credited",
      subjectId: "s1",
      message: () => ({ title: "t", body: "b", data: {} }),
    }, (_url, init) => {
      const to = (JSON.parse(init.body) as { to: string }[]).map((m) => m.to);
      requests.push(to);
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: to.map(() => ({ status: "ok" })) }) });
    });
  } finally {
    console.log = log;
  }
  return { requests: requests.sort(), claims };
}

Deno.test("an own place's notice reaches Mesita and Mesita Wallet, each app in its own request", async () => {
  assertEquals(await reached({}), { requests: [["consumer"], ["wallet"]], claims: 1 });
});

Deno.test("a reservation's notice finds its place through the reservation", async () => {
  assertEquals((await reached({ kind: "reservation", payload: { reservation_id: RESERVATION } })).requests, [["consumer"], ["wallet"]]);
});

const KEPT_OUT: [string, World][] = [
  ["the flag is off", { flag: false }],
  ["the place is not the guest's own", { own: [] }],
  ["the notice names no place", { payload: {} }],
  ["a bid ended", { kind: "bid_ended" }],
  ["a won bid's credit", { payload: { place_id: PLACE, bid_id: RESERVATION } }],
  ["a place's account ended", { kind: "commerce_ended" }],
  ["the own places could not be read", { broken: true }],
];
for (const [why, world] of KEPT_OUT) {
  Deno.test(`Mesita Wallet hears nothing when ${why}, and Mesita still does`, async () => {
    assertEquals((await reached(world)).requests, [["consumer"]]);
  });
}

Deno.test("a notice only Mesita Wallet would refuse uses up no try", async () => {
  assertEquals(await reached({ apps: ["wallet"], own: [] }), { requests: [], claims: 0 });
});

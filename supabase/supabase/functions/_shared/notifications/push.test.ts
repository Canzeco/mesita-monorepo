import { assertEquals } from "jsr:@std/assert@1";

import { type Delivery, deliverPush, membersDevices, type PushMessage, sendPush } from "./push.ts";

const MESSAGE: PushMessage = { title: "A", body: "Confirmed your table.", data: { state: "confirmed" } };

/** Every token with the same message. */
const to = (tokens: string[]) => tokens.map((token) => ({ token, message: MESSAGE }));

/** Expo's 200: one ticket per message, in order. */
const OK = { status: "ok", id: "ticket" };
const GONE = { status: "error", message: "not a registered device", details: { error: "DeviceNotRegistered" } };
const BUSY = { status: "error", message: "slow down", details: { error: "MessageRateExceeded" } };
const answer = (tickets: unknown[]) => ({ ok: true, json: () => Promise.resolve({ data: tickets }) });
const refusal = { ok: false, json: () => Promise.resolve({ errors: [{ code: "API_ERROR" }] }) };
const NOT_SENT: Delivery = { sent: false, dead: [] };

Deno.test("a dead provider is tried three times and then stops", async () => {
  let calls = 0;
  const delivery = await deliverPush(to(["ExponentPushToken[x]"]), () => {
    calls += 1;
    return Promise.resolve(refusal);
  });
  assertEquals(delivery, NOT_SENT);
  assertEquals(calls, 3);
});

Deno.test("the first success is not sent again", async () => {
  let calls = 0;
  const delivery = await deliverPush(to(["ExponentPushToken[x]"]), () => {
    calls += 1;
    return Promise.resolve(answer([OK]));
  });
  assertEquals([delivery, calls], [{ sent: true, dead: [] }, 1]);
});

Deno.test("no token means no request", async () => {
  let calls = 0;
  const delivery = await deliverPush(to(["", ""]), () => {
    calls += 1;
    return Promise.resolve(answer([OK]));
  });
  assertEquals([delivery, calls], [NOT_SENT, 0]);
});

// A lost notification is data loss (MESITA-5638): Expo answers 200 and says
// per token whether it took the push.
Deno.test("a 200 whose tickets are all errors is not sent, and is not offered again in the same send", async () => {
  let calls = 0;
  const delivery = await deliverPush(
    to(["ExponentPushToken[x]", "ExponentPushToken[y]"]),
    () => {
      calls += 1;
      return Promise.resolve(answer([GONE, BUSY]));
    },
  );
  assertEquals(delivery, { sent: false, dead: ["ExponentPushToken[x]"] });
  assertEquals(calls, 1);
});

Deno.test("one ok ticket is a send; the token Expo says no device holds is named", async () => {
  const delivery = await deliverPush(
    to(["ExponentPushToken[x]", "", "ExponentPushToken[y]", "ExponentPushToken[z]"]),
    // The empty token is not offered, so the tickets line up with x, y, z.
    () => Promise.resolve(answer([BUSY, GONE, OK])),
  );
  assertEquals(delivery, { sent: true, dead: ["ExponentPushToken[y]"] });
});

Deno.test("a 200 with no tickets is no answer: the same body is tried again", async () => {
  const bodies: unknown[] = [{}, { data: [] }, "ok"];
  let calls = 0;
  const delivery = await deliverPush(to(["ExponentPushToken[x]"]), () => {
    const body = bodies[calls];
    calls += 1;
    return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
  });
  assertEquals([delivery, calls], [NOT_SENT, 3]);

  // A body that is not JSON at all.
  calls = 0;
  const broken = await deliverPush(to(["ExponentPushToken[x]"]), () => {
    calls += 1;
    return Promise.resolve({ ok: true, json: () => Promise.reject(new Error("not json")) });
  });
  assertEquals([broken, calls], [NOT_SENT, 3]);
});


// A row the retired Mini app left behind (MESITA-8124) is not a Mesita install.
Deno.test("a stored row of an app that is gone gets no guest push and no team push", async () => {
  let claims = 0;
  const admin = (apps: string[]) => {
    const rows: Record<string, unknown> = {
      consumer_push_tokens: apps.map((app) => ({ consumer_id: "c1", token: app, locale: null, app })),
    };
    return {
      from: (table: string) => {
        const found = { data: rows[table] ?? null, error: null };
        const q: Record<string, unknown> = { then: (ok: (a: unknown) => unknown) => Promise.resolve(found).then(ok) };
        for (const step of ["select", "eq", "update", "in", "maybeSingle"]) q[step] = () => q;
        return q;
      },
      rpc: () => {
        claims += 1;
        return Promise.resolve({ data: true, error: null });
      },
      // deno-lint-ignore no-explicit-any
    } as any;
  };
  const reached = async (apps: string[]) => {
    const sent: string[] = [];
    await sendPush(admin(apps), {
      notificationId: "n1",
      consumerId: "c1",
      eventType: "bonus_credited",
      subjectId: "s1",
      message: () => MESSAGE,
    }, (_url, init) => {
      const tokens = (JSON.parse(init.body) as { to: string }[]).map((push) => push.to);
      sent.push(...tokens);
      return Promise.resolve(answer(tokens.map(() => OK)));
    });
    return sent;
  };
  assertEquals([await reached(["consumer", "mini", "business"]), claims], [["consumer"], 1]);
  // No Mesita install: nothing is sent and no try is used.
  assertEquals([await reached(["mini"]), claims], [[], 1]);
  assertEquals((await membersDevices(admin(["mini"]), ["c1"]))?.size, 0);
});

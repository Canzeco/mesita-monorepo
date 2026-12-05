import { assertEquals } from "jsr:@std/assert@1";

import { type Delivery, deliverPush, type PushMessage } from "./push.ts";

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


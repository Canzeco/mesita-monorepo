// MESITA-6198: sending credit, run. Money: a key drawn taken again and again
// is a 500 after exactly GIFT_CODE_DRAWS tries; a replay never shows the key
// again; the live kill switch stops before any RPC; a removed place has its
// own refusal; and the stored hash is the HMAC of the key shown once.
import { assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { sendCredit } from "./gift-send.ts";
import { GIFT_CODE_DRAWS, legacyGiftHash } from "./gift.ts";
import { hmacGiftToken } from "./gift-seal.ts";
import { type FakeResult, fakeAdmin } from "../testing/fake-admin.ts";

const GUEST = "00000000-0000-4000-8000-00000000c199";
const PLACE = "00000000-0000-4000-8000-00000000b199";
const REQ = "00000000-0000-4000-8000-00000000d199";
const ENV = { serviceKey: "service-key-for-the-test" };
const INPUT = { placeId: PLACE, amountCents: 1000, requestId: REQ };
const PLACE_ROW = { id: PLACE, name: "Place", state: "active", currency: "mxn", boost_tier: null, profile_photo: null };

function run(opts: { sendingLive: boolean; place?: unknown; send?: FakeResult }) {
  return fakeAdmin({
    table: (op) => {
      if (op.table === "app_config") return { data: { money_config: { sending_live: opts.sendingLive } } };
      if (op.table === "places") return { data: opts.place === undefined ? PLACE_ROW : opts.place };
      return { data: null };
    },
    rpc: (name) =>
      name === "wallet_send_credit"
        ? (opts.send ?? { data: { ok: true, outcome: "sent", gift_id: REQ, amount_cents: 1000, currency: "mxn" } })
        : { data: { ok: true } },
  });
}

async function live<T>(on: boolean, f: () => Promise<T>): Promise<T> {
  const keys = ["PAYMENTS_STRIPE_MODE", "STRIPE_ALLOW_LIVE"];
  const was = keys.map((k) => Deno.env.get(k));
  Deno.env.set("PAYMENTS_STRIPE_MODE", on ? "live" : "test");
  Deno.env.set("STRIPE_ALLOW_LIVE", on ? "true" : "false");
  try {
    return await f();
  } finally {
    keys.forEach((k, i) => (was[i] === undefined ? Deno.env.delete(k) : Deno.env.set(k, was[i]!)));
  }
}

Deno.test("sendCredit: a replayed request (already_sent) never shows the key again", async () => {
  await live(false, async () => {
    const fake = run({ sendingLive: false, send: { data: { ok: true, outcome: "already_sent", gift_id: REQ, amount_cents: 1000, currency: "mxn" } } });
    const res = await sendCredit(fake.client, ENV, GUEST, INPUT);
    assertEquals(res.status, 200);
    const body = await res.json();
    assertEquals(body.outcome, "already_sent");
    assertEquals(body.token, null);
  });
});

Deno.test("sendCredit: a first send shows the key once, and what is stored is its HMAC", async () => {
  await live(false, async () => {
    const fake = run({ sendingLive: false });
    const body = await (await sendCredit(fake.client, ENV, GUEST, INPUT)).json();
    assertEquals(typeof body.token, "string");
    assertEquals(body.token.length, 6);
    const args = fake.rpcs.find((r) => r.name === "wallet_send_credit")!.args;
    assertEquals(args.p_token_hash, await hmacGiftToken(body.token, ENV.serviceKey));
    assertNotEquals(args.p_token_hash, await legacyGiftHash(body.token));
    assertEquals("p_code_hash" in args, false);
  });
});

Deno.test("sendCredit: a key always taken is a 500 after exactly GIFT_CODE_DRAWS draws", async () => {
  await live(false, async () => {
    const fake = run({ sendingLive: false, send: { data: { ok: false, code: "code_taken" } } });
    const res = await sendCredit(fake.client, ENV, GUEST, INPUT);
    assertEquals(res.status, 500);
    assertEquals(fake.rpcs.filter((r) => r.name === "wallet_send_credit").length, GIFT_CODE_DRAWS);
    // Each draw is a new key.
    assertEquals(new Set(fake.rpcs.map((r) => r.args.p_token_hash)).size, GIFT_CODE_DRAWS);
  });
});

Deno.test("sendCredit: live with sending_live off is 409 not_live and calls no RPC", async () => {
  await live(true, async () => {
    const fake = run({ sendingLive: false });
    const res = await sendCredit(fake.client, ENV, GUEST, INPUT);
    assertEquals(res.status, 409);
    assertEquals((await res.json()).code, "not_live");
    assertEquals(fake.rpcs.length, 0);
    assertEquals(fake.ops.some((o) => o.table === "places"), false);
  });
});

Deno.test("sendCredit: a place that is gone is place_gone, not the link's gone", async () => {
  await live(false, async () => {
    const fake = run({ sendingLive: false, place: null });
    const res = await sendCredit(fake.client, ENV, GUEST, INPUT);
    assertEquals(res.status, 404);
    assertEquals((await res.json()).code, "place_gone");
    assertEquals(fake.rpcs.length, 0);
  });
});

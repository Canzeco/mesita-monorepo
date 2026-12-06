// MESITA-6198: a friend's wrong-key cap, run. The cap is counted and checked
// in ONE guard call before the lookup (so parallel guesses cannot all pass),
// a real link gives its attempt back, and a key stored under the old SHA-256
// is moved onto its HMAC the first time it is found.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { claimCredit } from "./gift-claim.ts";
import { hmacGiftToken } from "./gift-seal.ts";
import { type FakeOp, type FakeResult, fakeAdmin } from "../testing/fake-admin.ts";

const GUEST = "00000000-0000-4000-8000-00000000c198";
const PLACE = "00000000-0000-4000-8000-00000000b198";
const KEY = { serviceKey: "service-key-for-the-test" };
const TOKEN = "ABC123";

const OPEN_GUARD = { data: { ok: true, code: "ok" } };
const GIFT = { place_id: PLACE, amount_cents: 20000, currency: "mxn", status: "open", sender_id: "someone-else", recipient_id: null, livemode: false };

function run(opts: {
  guard?: FakeResult;
  gift?: (op: FakeOp) => FakeResult;
  claim?: FakeResult;
  look?: boolean;
  livemode?: boolean;
}) {
  const fake = fakeAdmin({
    table: (op) => {
      if (op.table === "wallet_gifts") return opts.gift ? opts.gift(op) : { data: op.kind === "update" ? [] : null };
      return { data: null };
    },
    rpc: (name) => {
      if (name === "wallet_gift_link_guard") return opts.guard ?? OPEN_GUARD;
      if (name === "wallet_claim_gift") return opts.claim ?? { data: { ok: false, code: "gone" } };
      return { data: { ok: true } };
    },
  });
  const guardCalls = () => fake.rpcs.filter((r) => r.name === "wallet_gift_link_guard").map((r) => r.args);
  const call = () => claimCredit(fake.client, KEY, GUEST, { token: TOKEN, look: opts.look ?? true, livemode: opts.livemode ?? false });
  return { fake, guardCalls, call };
}

Deno.test("claimCredit: a guard answering not-ok is 429 and no gift is looked up", async () => {
  for (const look of [true, false]) {
    const t = run({ guard: { data: { ok: false, code: "too_many_misses" } }, look });
    const res = await t.call();
    assertEquals(res.status, 429);
    assertEquals((await res.json()).code, "too_many_tries");
    assertEquals(t.fake.ops.length, 0);
    assertEquals(t.fake.rpcs.map((r) => r.name), ["wallet_gift_link_guard"]);
  }
});

Deno.test("claimCredit: a guard that cannot answer fails closed, nothing is looked up", async () => {
  const t = run({ guard: { error: { message: "down" } } });
  assertEquals((await t.call()).status, 500);
  assertEquals(t.fake.ops.length, 0);
});

Deno.test("claimCredit: a look with no row counts one wrong key and gives nothing back", async () => {
  const t = run({});
  const res = await t.call();
  assertEquals(res.status, 404);
  assertEquals(t.guardCalls().length, 1);
  assertEquals(t.guardCalls()[0].p_miss, true);
  assertEquals(t.guardCalls()[0].p_bucket, `c:${GUEST}`);
});

Deno.test("claimCredit: a claim the RPC answers gone counts one wrong key and gives nothing back", async () => {
  const t = run({ look: false });
  const res = await t.call();
  assertEquals(res.status, 404);
  assertEquals(t.guardCalls().length, 1);
  assertEquals(t.guardCalls()[0].p_miss, true);
});

Deno.test("claimCredit: a look whose row is the other mode is 404 and the attempt is given back", async () => {
  const t = run({ gift: () => ({ data: { ...GIFT, livemode: true } }), livemode: false });
  const res = await t.call();
  assertEquals(res.status, 404);
  const calls = t.guardCalls();
  assertEquals(calls.length, 2);
  assertEquals(calls[0].p_miss, true);
  assertEquals(calls[1].p_hit, true);
});

Deno.test("claimCredit: a real link gives its attempt back; a refused real link too", async () => {
  const seen = run({ gift: () => ({ data: GIFT }) });
  const res = await seen.call();
  assertEquals(res.status, 200);
  assertEquals(seen.guardCalls().map((c) => c.p_hit === true), [false, true]);

  const own = run({ look: false, claim: { data: { ok: false, code: "own_gift" } } });
  assertEquals((await own.call()).status, 409);
  assertEquals(own.guardCalls().map((c) => c.p_hit === true), [false, true]);
});

Deno.test("claimCredit: a key stored under the old sha256 moves onto its HMAC when first found", async () => {
  const expected = await hmacGiftToken(TOKEN, KEY.serviceKey);
  let reads = 0;
  const t = run({
    gift: (op) => {
      if (op.kind === "update") return { data: [{ id: "g1" }] };
      reads++;
      return { data: reads === 1 ? null : GIFT };
    },
  });
  const res = await t.call();
  assertEquals(res.status, 200);
  const update = t.fake.ops.find((o) => o.kind === "update");
  assertEquals((update?.payload as { token_hash: string }).token_hash, expected);
  assert(update?.filters.token_hash !== expected, "found by the legacy hash");
  // The first look used the HMAC, never the bare hash.
  assertEquals(t.fake.ops.find((o) => o.kind === "select")?.filters.token_hash, expected);
  // Found after the move: a real link, so its attempt is given back.
  assertEquals(t.guardCalls().map((c) => c.p_hit === true), [false, true]);
});

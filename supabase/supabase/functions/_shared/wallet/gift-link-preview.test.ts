// MESITA-6455 — consumer-gift-preview-get, run against a fake database. The
// wrong-key cap is checked before any lookup; a taken-back link answers its
// status alone (no amount, no place, no sender, and neither is read); the
// other payments mode and an unknown key stay one 404 `gone`.
import { assertEquals } from "jsr:@std/assert@1";
import { previewGift } from "./gift-link-preview.ts";
import { type FakeOp, type FakeResult, fakeAdmin } from "../testing/fake-admin.ts";

const ENV = { url: "http://127.0.0.1:1", anonKey: "anon-key-for-the-test", serviceKey: "service-key-for-the-test" };
const TOKEN = "ABC123";
const ROW = {
  place_id: "00000000-0000-4000-8000-00000000b455",
  amount_cents: 20000,
  currency: "mxn",
  status: "taken_back",
  livemode: false,
  sender_id: "00000000-0000-4000-8000-00000000c455",
};

function run(opts: { guard?: FakeResult; gift?: (op: FakeOp) => FakeResult }) {
  const fake = fakeAdmin({
    table: (op) => {
      if (op.table === "wallet_gifts") return opts.gift ? opts.gift(op) : { data: op.kind === "update" ? [] : null };
      return { data: null };
    },
    rpc: (name) => (name === "wallet_gift_link_guard" ? opts.guard ?? { data: { ok: true, code: "ok" } } : { data: null }),
  });
  return { fake, call: () => previewGift(ENV, fake.client, TOKEN) };
}

Deno.test("previewGift: past the wrong-key cap nothing is looked up, and it is gone", async () => {
  const t = run({ guard: { data: { ok: false, code: "too_many_misses" } }, gift: () => ({ data: ROW }) });
  const res = await t.call();
  assertEquals(res.status, 404);
  assertEquals((await res.json()).code, "gone");
  assertEquals(t.fake.ops.length, 0);
});

Deno.test("previewGift: a guard that cannot answer shows nothing and looks nothing up", async () => {
  const t = run({ guard: { error: { message: "down" } }, gift: () => ({ data: ROW }) });
  assertEquals((await t.call()).status, 404);
  assertEquals(t.fake.ops.length, 0);
});

Deno.test("previewGift: a taken-back link says only taken_back: no amount, place or sender", async () => {
  const t = run({ gift: () => ({ data: ROW }) });
  const res = await t.call();
  assertEquals(res.status, 200);
  assertEquals(res.headers.get("Cache-Control"), "no-store");
  assertEquals(await res.json(), { ok: true, gift: { status: "taken_back" } });
  // Only the gift itself was read: no sender row.
  assertEquals(t.fake.ops.map((o) => o.table), ["wallet_gifts"]);
});

Deno.test("previewGift: a taken-back link of the other payments mode is gone", async () => {
  const t = run({ gift: () => ({ data: { ...ROW, livemode: true } }) });
  const res = await t.call();
  assertEquals(res.status, 404);
  assertEquals((await res.json()).code, "gone");
});

Deno.test("previewGift: an unknown key is gone", async () => {
  const t = run({});
  const res = await t.call();
  assertEquals(res.status, 404);
  assertEquals((await res.json()).code, "gone");
});

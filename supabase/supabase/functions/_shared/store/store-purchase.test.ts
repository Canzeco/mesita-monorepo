// MESITA-7583: money path. The flag off moves nothing, a receipt never runs
// unchecked, a store transaction is recorded and granted once, and a refund
// takes back once.

import { assertEquals } from "jsr:@std/assert@1";
import {
  type NoticeResult,
  receiveStoreNotice,
  receiveStorePurchase,
  type StoreDeps,
  type StoreRow,
  type VerifiedPurchase,
  type VerifyResult,
} from "./store-purchase.ts";
import { storeKeysMissing, verifyStoreNotice, verifyStoreReceipt } from "./store-verify.ts";

const GUEST = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const purchase: VerifiedPurchase = {
  store: "apple",
  storeTransactionId: "2000000123",
  product: "premier_year",
  accountToken: null,
  sandbox: true,
  purchasedAt: null,
};

function fake(opts: {
  on?: boolean;
  verify?: VerifyResult;
  notice?: NoticeResult;
  grant?: "granted" | "not_built";
  owner?: string;
}) {
  const calls: string[] = [];
  const rows = new Map<string, StoreRow>();
  const deps: StoreDeps = {
    flagOn: () => Promise.resolve(opts.on ?? true),
    verifyReceipt: () => {
      calls.push("verify");
      return Promise.resolve(opts.verify ?? { ok: true, purchase });
    },
    verifyNotice: () => {
      calls.push("verifyNotice");
      return Promise.resolve(opts.notice ?? { ok: true, notice: { kind: "refund", store: "apple", storeTransactionId: "2000000123" } });
    },
    record: (consumerId, p) => {
      calls.push("record");
      const key = `${p.store}:${p.storeTransactionId}`;
      const standing = rows.get(key);
      if (standing) return Promise.resolve({ row: standing, replayed: true });
      const row: StoreRow = {
        id: `row-${rows.size + 1}`,
        store: p.store,
        store_transaction_id: p.storeTransactionId,
        product: p.product,
        consumer_id: opts.owner ?? consumerId,
        status: "verified",
      };
      rows.set(key, row);
      return Promise.resolve({ row, replayed: false });
    },
    markGranted: (row) => {
      calls.push("markGranted");
      const next = { ...row, status: "granted" as const };
      rows.set(`${row.store}:${row.store_transaction_id}`, next);
      return Promise.resolve(next);
    },
    markRefunded: (store, id) => {
      calls.push("markRefunded");
      const row = rows.get(`${store}:${id}`) ?? null;
      if (!row) return Promise.resolve({ row: null, changed: false });
      if (row.status === "refunded") return Promise.resolve({ row, changed: false });
      const next = { ...row, status: "refunded" as const };
      rows.set(`${store}:${id}`, next);
      return Promise.resolve({ row: next, changed: true });
    },
    grant: () => {
      calls.push("grant");
      return Promise.resolve({ result: opts.grant ?? "granted" });
    },
    revoke: () => {
      calls.push("revoke");
      return Promise.resolve();
    },
  };
  return { deps, calls, rows };
}

const body = { store: "apple", product: "premier_year", receipt: "signed.jws.here" };

Deno.test("flag off: the receipt door answers 404 and checks, writes and grants nothing", async () => {
  const { deps, calls } = fake({ on: false });
  const a = await receiveStorePurchase(deps, GUEST, body);
  assertEquals(a.status, 404);
  assertEquals(a.body.code, "not_available");
  assertEquals(calls, []);
});

Deno.test("flag off: a store notice answers 404 and moves nothing, so the store sends it again", async () => {
  const { deps, calls } = fake({ on: false });
  const a = await receiveStoreNotice(deps, "google", "{}");
  assertEquals(a.status, 404);
  assertEquals(calls, []);
});

Deno.test("no store keys: 503 not_configured and nothing is recorded", async () => {
  const env = () => undefined;
  const { deps, calls } = fake({ verify: await verifyStoreReceipt("apple", "x", env) });
  const a = await receiveStorePurchase(deps, GUEST, body);
  assertEquals(a.status, 503);
  assertEquals(a.body.code, "not_configured");
  assertEquals(calls, ["verify"]);
});

Deno.test("the real check never trusts a receipt: keys set still answers not_built", async () => {
  const env = (name: string) => `set-${name}`;
  assertEquals(storeKeysMissing("google", env), []);
  assertEquals((await verifyStoreReceipt("google", "token", env)).ok, false);
  assertEquals((await verifyStoreNotice("apple", "{}", env)).ok, false);
  assertEquals(storeKeysMissing("apple", () => undefined).length, 4);
});

Deno.test("a bad body or a receipt for another product is refused before any write", async () => {
  const { deps, calls } = fake({});
  assertEquals((await receiveStorePurchase(deps, GUEST, { ...body, product: "voucher" })).status, 400);
  assertEquals((await receiveStorePurchase(deps, GUEST, { ...body, store: "stripe" })).status, 400);
  const other = await receiveStorePurchase(deps, GUEST, { ...body, product: "place_add" });
  assertEquals(other.body.code, "invalid_receipt");
  assertEquals(calls.includes("record"), false);
});

Deno.test("one store transaction grants once, however many times the receipt arrives", async () => {
  const { deps, calls } = fake({});
  const first = await receiveStorePurchase(deps, GUEST, body);
  const again = await receiveStorePurchase(deps, GUEST, body);
  assertEquals(first.body, { ok: true, status: "granted", granted: true, replayed: false });
  assertEquals(again.body, { ok: true, status: "granted", replayed: true });
  assertEquals(calls.filter((c) => c === "grant").length, 1);
});

Deno.test("another account's store transaction is refused and grants nothing", async () => {
  const { deps, calls } = fake({ owner: OTHER });
  const a = await receiveStorePurchase(deps, GUEST, body);
  assertEquals(a.status, 409);
  assertEquals(calls.includes("grant"), false);
});

Deno.test("while the grant is not wired the row stays verified and nothing is granted", async () => {
  const { deps, calls } = fake({ grant: "not_built" });
  const a = await receiveStorePurchase(deps, GUEST, body);
  assertEquals(a.body.granted, false);
  assertEquals(calls.includes("markGranted"), false);
});

Deno.test("a store refund takes the grant back once; a repeat and an unknown id change nothing", async () => {
  const { deps, calls } = fake({});
  await receiveStorePurchase(deps, GUEST, body);
  const first = await receiveStoreNotice(deps, "apple", "{}");
  const again = await receiveStoreNotice(deps, "apple", "{}");
  assertEquals(first.body, { ok: true, status: "refunded", replayed: false });
  assertEquals(again.body, { ok: true, status: "refunded", replayed: true });
  assertEquals(calls.filter((c) => c === "revoke").length, 1);

  const unknown = fake({});
  const u = await receiveStoreNotice(unknown.deps, "apple", "{}");
  assertEquals(u.body.unknown, true);
  assertEquals(unknown.calls.includes("revoke"), false);
});

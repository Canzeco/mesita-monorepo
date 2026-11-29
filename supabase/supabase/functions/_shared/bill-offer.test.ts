// MESITA-5145: the Pay Bill offer's pick and its buy request_id. Money (the
// bonus is a discount on a sale the place already had), so pinned.
import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { billOfferRequestId, type BillOfferInput, pickBillOffer, retryBillOffer, uuidV5 } from "./bill-offer.ts";
import { catalogLines } from "./vouchers.ts";

// The live package in pesos: Welcome and Small MX$100, Medium MX$1,000, Big MX$10,000.
const catalog = catalogLines("mxn");
const SELL = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"];
const at = (remainderCents: number, more: Partial<BillOfferInput> = {}): BillOfferInput => ({
  remainderCents,
  catalog,
  sell: SELL,
  welcomeUsed: false,
  ...more,
});

Deno.test("bill 500: Medium, $500 to the bill, $500 stays, +$150 in 3 hours", () => {
  assertEquals(pickBillOffer(at(500_00)), {
    voucher: "voucher_1000",
    price_cents: 1_000_00,
    to_bill_cents: 500_00,
    left_cents: 500_00,
    bonus_cents: 150_00,
    bonus_after_sec: 10800,
  });
});

Deno.test("bill 50: Welcome while unused, else Small", () => {
  assertEquals(pickBillOffer(at(50_00))?.voucher, "voucher_welcome");
  assertEquals(pickBillOffer(at(50_00, { welcomeUsed: true }))?.voucher, "voucher_200");
  // Welcome not on sale for this guest: Small.
  assertEquals(pickBillOffer(at(50_00, { sell: ["voucher_200", "voucher_1000"] }))?.voucher, "voucher_200");
});

Deno.test("bill 2,000 and bill 20,000: no box (Medium does not cover; Big is never offered)", () => {
  assertEquals(pickBillOffer(at(2_000_00)), null);
  assertEquals(pickBillOffer(at(20_000_00)), null);
  // Even exactly Big's price: never Big.
  assertEquals(pickBillOffer(at(10_000_00)), null);
  assertEquals(pickBillOffer(at(5_000_00)), null);
});

Deno.test("at most 2x what is left: bill 40 gets no MX$100 voucher; credit covering the bill is no box", () => {
  assertEquals(pickBillOffer(at(40_00)), null);
  assertEquals(pickBillOffer(at(49_99)), null);
  assertEquals(pickBillOffer(at(50_00))?.price_cents, 100_00);
  assertEquals(pickBillOffer(at(0)), null);
  assertEquals(pickBillOffer(at(-100)), null);
  // Medium covers 400..1,000 under the 2x rule; 1,001 has none.
  assertEquals(pickBillOffer(at(499_99)), null);
  assertEquals(pickBillOffer(at(1_000_00))?.voucher, "voucher_1000");
  assertEquals(pickBillOffer(at(1_000_01)), null);
});

Deno.test("nothing on sale, or only Big: no box", () => {
  assertEquals(pickBillOffer(at(500_00, { sell: [] })), null);
  assertEquals(pickBillOffer(at(5_000_00, { sell: ["voucher_5000"] })), null);
  assertEquals(pickBillOffer(at(50_00, { sell: ["voucher_vip"] })), null);
});

Deno.test("the retry after place_cap or welcome_first keeps the 2x and no-Big rules", () => {
  // Small refused on a 60 bill: Medium is over 2x, so no box.
  assertEquals(retryBillOffer(at(60_00, { welcomeUsed: true }), "voucher_200"), null);
  // Welcome refused: Small is not larger, so it is skipped too; Medium over 2x.
  assertEquals(retryBillOffer(at(60_00), "voucher_welcome"), null);
  // Medium refused on a 600 bill: Big is never offered.
  assertEquals(retryBillOffer(at(600_00), "voucher_1000"), null);
  // A larger voucher within 2x: offered (a catalog where Medium is 150).
  const close = { ...catalog, voucher_1000: { ...catalog.voucher_1000, price_cents: 150_00 } };
  assertEquals(retryBillOffer(at(90_00, { catalog: close, welcomeUsed: true }), "voucher_200")?.voucher, "voucher_1000");
});

/** A reference UUIDv5 on WebCrypto's SHA-1, to check the pure one against. */
async function referenceV5(ns: string, name: string): Promise<string> {
  const nsBytes = (ns.replace(/-/g, "").match(/../g) ?? []).map((h) => parseInt(h, 16));
  const data = new Uint8Array([...nsBytes, ...new TextEncoder().encode(name)]);
  const b = [...new Uint8Array(await crypto.subtle.digest("SHA-1", data))].slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

Deno.test("uuidV5 is RFC 4122 version 5 (the known vector, and WebCrypto's SHA-1 on long and non-ASCII names)", async () => {
  const DNS = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
  assertEquals(uuidV5(DNS, "www.example.com"), "2ed6657d-e927-568b-95e1-2665a8aea6a2");
  for (const name of ["", "a", "bill:".repeat(40) + "ñé✓🙂", "x".repeat(55), "x".repeat(56), "x".repeat(64)]) {
    assertEquals(uuidV5(DNS, name), await referenceV5(DNS, name), JSON.stringify(name.slice(0, 10)));
  }
});

Deno.test("the bill-offer request_id: the same on a double tap, new after a decline or with another card", () => {
  const base = { billId: "3b1f0c1e-7a0d-4c9e-9a51-8f1d0f2b6c11", voucher: "voucher_1000", cardId: "pm_1", attempt: 0 };
  const first = billOfferRequestId(base);
  assertEquals(billOfferRequestId({ ...base }), first);
  assert(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(first));
  assertNotEquals(billOfferRequestId({ ...base, attempt: 1 }), first);
  assertNotEquals(billOfferRequestId({ ...base, cardId: "pm_2", attempt: 1 }), billOfferRequestId({ ...base, attempt: 1 }));
  assertNotEquals(billOfferRequestId({ ...base, voucher: "voucher_200" }), first);
});

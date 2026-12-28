// MESITA-5145: the Pay Bill offer's pick and its buy request_id. Money (the
// bonus is a discount on a sale the place already had), so pinned.
import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { billOfferRequestId, type BillOfferInput, pickBillOffer, retryBillOffer, uuidV5 } from "./bill-offer.ts";
import { catalogLines } from "../wallet/vouchers.ts";

// The package in pesos (MESITA-8092): Small MX$200 +5%, Medium MX$500 +10%
// and Big MX$2,000 +20% sell.
const catalog = catalogLines("mxn");
const SELL = ["voucher_200", "voucher_1000", "voucher_5000"];
const at = (remainderCents: number, more: Partial<BillOfferInput> = {}): BillOfferInput => ({
  remainderCents,
  catalog,
  sell: SELL,
  ...more,
});

Deno.test("bill 1,000: Big, $1,000 to the bill, $1,000 stays, +$400 in 3 hours", () => {
  assertEquals(pickBillOffer(at(1_000_00)), {
    voucher: "voucher_5000",
    price_cents: 2_000_00,
    to_bill_cents: 1_000_00,
    left_cents: 1_000_00,
    bonus_cents: 400_00,
    bonus_after_sec: 10800,
  });
});

Deno.test("bill 100: Small", () => {
  assertEquals(pickBillOffer(at(100_00))?.voucher, "voucher_200");
});

Deno.test("the Pay Bill offer picks Medium (MESITA-8092): MX$300 left gets the MX$500 voucher, never a Big; a bill no voucher covers gets no box", () => {
  assertEquals(pickBillOffer(at(300_00)), {
    voucher: "voucher_1000",
    price_cents: 500_00,
    to_bill_cents: 300_00,
    left_cents: 200_00,
    bonus_cents: 50_00,
    bonus_after_sec: 10800,
  });
  // 250..500 is Medium's: it covers what is left at no more than 2x.
  assertEquals(pickBillOffer(at(250_00))?.voucher, "voucher_1000");
  assertEquals(pickBillOffer(at(500_00))?.voucher, "voucher_1000");
  assertEquals(pickBillOffer(at(249_99)), null);
  // Small still wins where it covers: the smallest voucher that does.
  assertEquals(pickBillOffer(at(200_00))?.voucher, "voucher_200");
  // A place that does not sell Medium offers none.
  assertEquals(pickBillOffer(at(300_00, { sell: ["voucher_200", "voucher_5000"] })), null);
  // 500.01..999.99: Medium does not cover, Big is over 2x.
  assertEquals(pickBillOffer(at(500_01)), null);
  assertEquals(pickBillOffer(at(600_00, { sell: ["voucher_1000"] })), null);
  assertEquals(pickBillOffer(at(2_000_01)), null);
  assertEquals(pickBillOffer(at(20_000_00)), null);
});

Deno.test("at most 2x what is left: bill 80 gets no MX$200 voucher; credit covering the bill is no box", () => {
  assertEquals(pickBillOffer(at(80_00)), null);
  assertEquals(pickBillOffer(at(99_99)), null);
  assertEquals(pickBillOffer(at(100_00))?.price_cents, 200_00);
  assertEquals(pickBillOffer(at(0)), null);
  assertEquals(pickBillOffer(at(-100)), null);
  // Big covers 1,000..2,000 under the 2x rule; 2,000.01 has none.
  assertEquals(pickBillOffer(at(999_99)), null);
  assertEquals(pickBillOffer(at(2_000_00))?.voucher, "voucher_5000");
  assertEquals(pickBillOffer(at(2_000_01)), null);
});

Deno.test("nothing on sale: no box; only Big on sale offers Big inside 2x", () => {
  assertEquals(pickBillOffer(at(500_00, { sell: [] })), null);
  assertEquals(pickBillOffer(at(1_500_00, { sell: ["voucher_5000"] }))?.voucher, "voucher_5000");
  assertEquals(pickBillOffer(at(150_00, { sell: ["voucher_5000"] })), null);
});

Deno.test("the retry after place_cap keeps the 2x rule and offers only a larger voucher", () => {
  // Small refused on a 120 bill: Medium and Big are over 2x, so no box.
  assertEquals(retryBillOffer(at(120_00), "voucher_200"), null);
  // Small refused on a 200 bill: Medium is larger and inside 2x.
  assertEquals(retryBillOffer(at(250_00, { catalog: { ...catalog, voucher_200: { ...catalog.voucher_200, price_cents: 250_00 } } }), "voucher_200")?.voucher, "voucher_1000");
  // Big refused on a 1,200 bill: nothing is larger.
  assertEquals(retryBillOffer(at(1_200_00), "voucher_5000"), null);
  // A larger voucher within 2x: offered (a catalog where Big is 300).
  const close = { ...catalog, voucher_5000: { ...catalog.voucher_5000, price_cents: 300_00 } };
  assertEquals(retryBillOffer(at(180_00, { catalog: close }), "voucher_200")?.voucher, "voucher_5000");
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

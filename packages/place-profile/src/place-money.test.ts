// Money: what a place's money read becomes on the web and the phone. A bad line
// is dropped, an older answer sells nothing, and a place's credit is never
// read above its limit.
import { describe, expect, it } from "vitest";

import { placeMoneyFrom } from "./place-to-detail";

describe("placeMoneyFrom", () => {
  it("reads the offer, the catalog and the balance; a bad line is dropped", () => {
    const m = placeMoneyFrom({
      charges_enabled: true,
      test_mode: true,
      currency: "mxn",
      vouchers: { voucher_200: true, voucher_5000: true },
      sell: ["voucher_200", "bogus"],
      unavailable: { voucher_5000: "needs_card_payments" },
      catalog: {
        voucher_200: { price_cents: 20000, bonus_cents: 2000, credit_cents: 22000, available_after_sec: 3600 },
        voucher_5000: { price_cents: "100" },
      },
      balance: { available_cents: 22000, pending_cents: 0, held_cents: 0, spendable_cents: 22000 },
    });
    expect(m?.sell).toEqual(["voucher_200"]);
    expect(m?.unavailable).toEqual({ voucher_5000: "needs_card_payments" });
    expect(m?.catalog.voucher_200?.credit_cents).toBe(22000);
    expect(m?.catalog.voucher_5000).toBeUndefined();
    expect(m?.balance?.available_cents).toBe(22000);
    expect(m?.test_mode).toBe(true);
    expect(m?.vouchers.voucher_1000).toBe(false);
  });

  it("reads an older EF's money as nothing for sale", () => {
    const m = placeMoneyFrom({ charges_enabled: true, vouchers: { voucher_200: true } });
    expect(m?.sell).toEqual([]);
    expect(m?.balance).toBeNull();
    expect(m?.test_mode).toBe(false);
    expect(placeMoneyFrom(null)).toBeUndefined();
  });

  // MESITA-5583 (Genesis B4): the place's credit, in money.
  it("reads the place's credit available and limit; null stays null, an older read has none", () => {
    expect(placeMoneyFrom({ place_credit: { available_cents: 400000, limit_cents: 600000 } })?.place_credit).toEqual({ available_cents: 400000, limit_cents: 600000 });
    expect(placeMoneyFrom({ place_credit: null })?.place_credit).toBeNull();
    expect("place_credit" in placeMoneyFrom({ charges_enabled: true })!).toBe(false);
    // A bad number is no answer, never a wrong one; available never reads above the limit.
    expect("place_credit" in placeMoneyFrom({ place_credit: { available_cents: "4", limit_cents: 600000 } })!).toBe(false);
    expect("place_credit" in placeMoneyFrom({ place_credit: { available_cents: -1, limit_cents: 600000 } })!).toBe(false);
    expect(placeMoneyFrom({ place_credit: { available_cents: 700000, limit_cents: 600000 } })?.place_credit).toEqual({ available_cents: 600000, limit_cents: 600000 });
  });

  it("reads no 'few': an older answer's few is plenty, with its max_qty", () => {
    const m = placeMoneyFrom({ stock: { voucher_200: { state: "few", max_qty: 2 }, voucher_1000: { state: "sold_out", max_qty: 0 }, voucher_5000: { state: "plenty", max_qty: 1 } } });
    expect(m?.stock).toEqual({ voucher_200: { state: "plenty", max_qty: 2 }, voucher_1000: { state: "sold_out", max_qty: 0 }, voucher_5000: { state: "plenty", max_qty: 1 } });
  });

  it("the green mark is the server's; an older read without it keeps the old rule (MESITA-3408)", () => {
    expect(placeMoneyFrom({ charges_enabled: true, mesita_pay: false })?.mesita_pay).toBe(false);
    expect(placeMoneyFrom({ charges_enabled: false, mesita_pay: true })?.mesita_pay).toBe(true);
    expect(placeMoneyFrom({ charges_enabled: true })?.mesita_pay).toBe(true);
    expect(placeMoneyFrom({ charges_enabled: false })?.mesita_pay).toBe(false);
  });

  it("the pending time is the server's; a bad one is no time (MESITA-4224)", () => {
    const at = "2026-11-17T18:40:00.000Z";
    expect(placeMoneyFrom({ balance: { pending_cents: 100, next_ready_at: at } })?.balance?.next_ready_at).toBe(at);
    expect(placeMoneyFrom({ balance: { pending_cents: 100, next_ready_at: "soon" } })?.balance?.next_ready_at).toBeNull();
  });
});

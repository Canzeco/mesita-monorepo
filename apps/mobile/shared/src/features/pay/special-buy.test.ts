import { callEdge } from "@/lib/edge";

import { buyVoucher, buyVoucherExpress, BUY_REFUSAL } from "./api";
import { buyUnits, specialRefusalStep } from "./special-buy";

jest.mock("@/lib/edge", () => ({ ...jest.requireActual("@/lib/edge"), callEdge: jest.fn() }));
const call = callEdge as jest.Mock;

beforeEach(() => jest.clearAllMocks());

// MESITA-7727: money. A Special voucher is charged as one unit, alone.
test("a Special buy sends exactly one unit with the Special key, whatever quantity was asked", async () => {
  expect(buyUnits("special_small", 5)).toBe(1);
  expect(buyUnits("special_big", 2)).toBe(1);
  expect(buyUnits("voucher_200", 5)).toBe(5);

  call.mockResolvedValue({ purchase_id: "p1", card: { status: "succeeded", payment_intent_id: "pi" }, earlier: false });
  await buyVoucher({ placeId: "pl", requestId: "r1", cardId: "pm", voucher: "special_small", qty: buyUnits("special_small", 5), priceCents: 20000, creditCents: 26666 });
  expect(call).toHaveBeenCalledTimes(1);
  expect(call.mock.calls[0][0]).toBe("consumer-voucher-buy");
  expect(call.mock.calls[0][1].items).toEqual([{ voucher: "special_small", qty: 1, expected_cents: { price_cents: 20000, credit_cents: 26666 } }]);

  call.mockResolvedValue({ purchase_id: "p2", express: { status: "processing", payment_intent_id: "pi" }, earlier: false });
  await buyVoucherExpress({ placeId: "pl", requestId: "r2", voucher: "special_big", qty: buyUnits("special_big", 3), priceCents: 200000, creditCents: 266660 });
  expect(call.mock.calls[1][1].items).toEqual([{ voucher: "special_big", qty: 1, expected_cents: { price_cents: 200000, credit_cents: 266660 } }]);
});

// MESITA-7727: money. Sold out lists again; the screen never pays again by itself.
test("a refused Special buy lists again and never retries the charge", () => {
  for (const code of ["special_sold_out", "special_unavailable", "special_off", "special_alone"]) {
    expect(specialRefusalStep(code)).toEqual({ relist: true, retry: false });
    // Its own line, never the generic failure.
    expect(BUY_REFUSAL[code]).toBeTruthy();
    expect(BUY_REFUSAL[code]).not.toBe(BUY_REFUSAL.failed);
  }
  expect(specialRefusalStep("card_declined")).toEqual({ relist: false, retry: false });
  expect(specialRefusalStep(null)).toEqual({ relist: false, retry: false });
});

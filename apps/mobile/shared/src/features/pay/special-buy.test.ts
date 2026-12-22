import { callEdge, EdgeError } from "@/lib/edge";

import { buyVoucher, buyVoucherExpress, BUY_REFUSAL, replayVoucherBuy } from "./api";
import { buyUndecided, buyUnits, checkHeldBuy } from "./special-buy";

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

// MESITA-7727: a Special refusal has its own line, never the generic failure.
test("a refused Special buy says why", () => {
  for (const code of ["special_sold_out", "special_unavailable", "special_off", "special_alone"]) {
    expect(BUY_REFUSAL[code]).toBeTruthy();
    expect(BUY_REFUSAL[code]).not.toBe(BUY_REFUSAL.failed);
  }
});

// MESITA-7727: money. PAY ON AN UNDECIDED SPECIAL PURCHASE NEVER BUYS AGAIN.
const refusal = (code: string, retry: EdgeError["retry"] = "after-fix") =>
  new EdgeError({ fn: "consumer-voucher-buy", kind: "refusal", retry, code, status: 409, message: code, body: {}, requestId: null });
const byCard = { cardId: "pm", purchaseId: "p1", charged: null };
const answer = (status: string) => ({
  purchaseId: "p1",
  card: { status, payment_intent_id: "pi", client_secret: "s", stripe_account: "a", publishable_key: "k" },
  chargedCard: null,
});

test("the check sends the held request id and card once, with no price, so the server can only replay or refuse", async () => {
  call.mockResolvedValue({ purchase_id: "p1", card: { status: "processing", payment_intent_id: "pi" }, earlier: false });
  await checkHeldBuy(byCard, { replay: (cardId) => replayVoucherBuy({ placeId: "pl", requestId: "r1", cardId, voucher: "special_small" }), bankCheck: jest.fn() });
  expect(call).toHaveBeenCalledTimes(1);
  expect(call.mock.calls[0].slice(0, 2)).toEqual([
    "consumer-voucher-buy",
    { place_id: "pl", request_id: "r1", card_pm_id: "pm", items: [{ voucher: "special_small", qty: 1 }] },
  ]);
});

test("a held wallet purchase sends nothing: its status decides", async () => {
  const replay = jest.fn();
  expect(await checkHeldBuy({ ...byCard, cardId: null }, { replay, bankCheck: jest.fn() })).toEqual({ end: "wait", purchaseId: "p1", charged: null });
  expect(replay).not.toHaveBeenCalled();
});

test("a held card purchase ends only on paid or closed; its bank check is shown again", async () => {
  const bankCheck = jest.fn().mockResolvedValue(undefined);
  const check = (replay: () => Promise<ReturnType<typeof answer>>, held: Parameters<typeof checkHeldBuy>[0] = byCard) => checkHeldBuy(held, { replay, bankCheck });
  expect(await check(async () => answer("succeeded"))).toEqual({ end: "bought", purchaseId: "p1", charged: null });
  expect(bankCheck).not.toHaveBeenCalled();
  expect(await check(async () => answer("requires_action"))).toMatchObject({ end: "wait", purchaseId: "p1" });
  expect(bankCheck).toHaveBeenCalledTimes(1);
  const refused = (code: string, retry?: EdgeError["retry"]) => () => Promise.reject(refusal(code, retry));
  expect(await check(refused("card_declined"))).toEqual({ end: "closed", code: "card_declined" });
  // A purchase known to exist is never dropped on a refusal.
  for (const code of ["special_sold_out", "price_changed", "card_not_found", "in_progress", "card_failed"]) {
    expect(await check(refused(code))).toMatchObject({ end: "wait", purchaseId: "p1" });
  }
  // After a lost answer: the offer's own refusal proves nothing was opened;
  // anything else keeps it held.
  const lost = { ...byCard, purchaseId: null };
  expect(await check(refused("price_changed"), lost)).toEqual({ end: "none", code: "price_changed" });
  expect(await check(refused("special_sold_out"), lost)).toEqual({ end: "none", code: "special_sold_out" });
  for (const code of ["in_progress", "card_not_found", "network"]) {
    expect(await check(refused(code, "reconcile-first"), lost)).toMatchObject({ end: "wait", purchaseId: null });
  }
  expect(await check(async () => answer("processing"), lost)).toMatchObject({ end: "wait", purchaseId: "p1" });
});

test("only a buy that may have reached the server stays held", () => {
  expect(buyUndecided(refusal("timeout", "reconcile-first"))).toBe(true);
  expect(buyUndecided(refusal("in_progress"))).toBe(true);
  expect(buyUndecided(refusal("network", "safe"))).toBe(false);
  expect(buyUndecided(refusal("special_sold_out"))).toBe(false);
});

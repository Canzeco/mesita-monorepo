import { setSession } from "@/features/auth";
import { type HeldSpecial, heldSpecials } from "@/features/place";
import type { SpecialOfferRow } from "@/generated/shared/place-detail";
import { callEdge, EdgeError } from "@/lib/edge";

import { BUY_REFUSAL, buyVoucher, buyVoucherExpress, replayVoucherBuy } from "./voucher-api";
import { buyAttemptClosed, buyAttempts } from "./buy-attempt";
import { buyUnits, checkHeldBuy, foundNoPurchase, nextBuy, sendEnd, specialAttemptKey } from "./special-buy";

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
  await checkHeldBuy(byCard, { replay: (cardId) => replayVoucherBuy({ placeId: "pl", requestId: "r1", cardId, voucher: "special_small" }), bankCheck: jest.fn(), cancel: jest.fn() });
  expect(call).toHaveBeenCalledTimes(1);
  expect(call.mock.calls[0].slice(0, 2)).toEqual([
    "consumer-voucher-buy",
    { place_id: "pl", request_id: "r1", card_pm_id: "pm", items: [{ voucher: "special_small", qty: 1 }] },
  ]);
});

test("a held wallet purchase buys nothing: only the server's cancel of it says how it ended", async () => {
  const replay = jest.fn();
  const cancel = jest.fn();
  const check = () => checkHeldBuy({ ...byCard, cardId: null }, { replay, bankCheck: jest.fn(), cancel });
  cancel.mockRejectedValueOnce(refusal("in_progress"));
  expect(await check()).toEqual({ end: "wait", purchaseId: "p1", charged: null });
  cancel.mockResolvedValueOnce("credited");
  expect(await check()).toEqual({ end: "bought", purchaseId: "p1", charged: null });
  cancel.mockResolvedValueOnce("cancelled");
  expect(await check()).toEqual({ end: "closed", code: "closed" });
  expect(cancel.mock.calls).toEqual([["p1"], ["p1"], ["p1"]]);
  expect(replay).not.toHaveBeenCalled();
});

test("a held card purchase ends only on paid or closed; its bank check is shown again", async () => {
  const bankCheck = jest.fn().mockResolvedValue(undefined);
  const cancel = jest.fn();
  const check = (replay: () => Promise<ReturnType<typeof answer>>, held: Parameters<typeof checkHeldBuy>[0] = byCard) => checkHeldBuy(held, { replay, bankCheck, cancel });
  expect(await check(async () => answer("succeeded"))).toEqual({ end: "bought", purchaseId: "p1", charged: null });
  expect(bankCheck).not.toHaveBeenCalled();
  expect(await check(async () => answer("requires_action"))).toMatchObject({ end: "wait", purchaseId: "p1" });
  expect(bankCheck).toHaveBeenCalledTimes(1);
  const refused = (code: string, retry?: EdgeError["retry"]) => () => Promise.reject(refusal(code, retry));
  expect(await check(refused("card_declined"))).toEqual({ end: "closed", code: "card_declined" });
  // No sure answer, or the bank deciding: nothing is cancelled.
  expect(await check(refused("in_progress"))).toMatchObject({ end: "wait", purchaseId: "p1" });
  for (const code of ["card_failed", "timeout"]) expect(await check(refused(code, "reconcile-first"))).toMatchObject({ end: "wait", purchaseId: "p1" });
  expect(cancel).not.toHaveBeenCalled();
  // This id cannot finish it: only the server's cancel of that same purchase
  // ends it, and one that was paid meanwhile is bought.
  for (const code of ["special_sold_out", "price_changed", "card_not_found"]) {
    cancel.mockRejectedValueOnce(refusal("in_progress"));
    expect(await check(refused(code))).toMatchObject({ end: "wait", purchaseId: "p1" });
    cancel.mockResolvedValueOnce("credited");
    expect(await check(refused(code))).toMatchObject({ end: "bought", purchaseId: "p1" });
    cancel.mockResolvedValueOnce("cancelled");
    expect(await check(refused(code))).toEqual({ end: "closed", code: "closed" });
  }
  expect(cancel.mock.calls.every(([id]) => id === "p1")).toBe(true);
});

// The buy screen's tap by card, without the screen: what it sends, kept as it
// goes out. The answer comes later, so two taps can be out at once.
const row = (price: number): SpecialOfferRow => ({
  voucher: "special_small", price_cents: price, bonus_cents: 6666, credit_cents: price + 6666,
  available_after_sec: 0, left_count: 1, on_sale: true, reason: null, max_qty: 1,
});
const KEY = specialAttemptKey({ guestId: "g1", placeId: "pl", voucher: "special_small" });
const heldNow = (): HeldSpecial | undefined => heldSpecials.all()[0];
let ids = 0;
function tap(now: { row: SpecialOfferRow | undefined; cardId: string | undefined }) {
  const next = nextBuy(heldNow(), now);
  if (next?.act !== "send") return next;
  const { id } = buyAttempts.take(KEY, () => `id-${++ids}`);
  heldSpecials.send({ guestId: "g1", placeId: "pl", row: next.row, key: KEY, requestId: id, cardId: next.cardId });
  return { id, price: next.row.price_cents, cardId: next.cardId };
}

describe("a Special buy by card carries one request id until its purchase ends", () => {
  beforeEach(() => setSession({ guestId: "g1" }));
  afterEach(() => {
    setSession({ guestId: null });
    heldSpecials.all().forEach((h) => heldSpecials.end(h.requestId));
    buyAttempts.end(KEY);
  });

  test("a tap while the first send is out, or was lost, sends the same buy with the same request id", () => {
    const first = tap({ row: row(20000), cardId: "pm_1" });
    // The screen was left and opened again: another card, another price, or no row left.
    expect(tap({ row: row(25000), cardId: "pm_2" })).toEqual(first);
    expect(tap({ row: undefined, cardId: undefined })).toEqual(first);
  });

  test("a refusal while the first send is unknown frees the card and the price, never the request id", () => {
    const first = tap({ row: row(20000), cardId: "pm_1" }) as { id: string };
    for (const code of ["price_changed", "card_not_found", "http_404", "special_sold_out"]) {
      tap({ row: row(20000), cardId: "pm_1" });
      expect(buyAttemptClosed(code, false)).toBe(false);
      heldSpecials.refused(first.id, sendEnd(refusal(code)) === "refused");
      expect(heldNow()).toMatchObject({ requestId: first.id, unlocked: true });
    }
    expect(tap({ row: row(25000), cardId: "pm_2" })).toEqual({ id: first.id, price: 25000, cardId: "pm_2" });
    // The first send's answer lands: from here the purchase is only checked.
    heldSpecials.known(first.id, "p1", null);
    expect(tap({ row: row(25000), cardId: "pm_2" })).toMatchObject({ act: "check", held: { purchaseId: "p1" } });
  });

  test("a buy refused as already on its way is not held", () => {
    const first = tap({ row: row(20000), cardId: "pm_1" }) as { id: string };
    expect(sendEnd(refusal("in_progress"))).toBe("waiting");
    heldSpecials.refused(first.id, false);
    expect(heldNow()).toBeUndefined();
    // Sent again while an earlier one is unknown, it stays as it was agreed.
    const again = tap({ row: row(20000), cardId: "pm_1" });
    tap({ row: row(20000), cardId: "pm_1" });
    heldSpecials.refused(first.id, false);
    expect(tap({ row: row(25000), cardId: "pm_2" })).toEqual(again);
  });

  test("only the end of its own purchase frees the request id, and signing out does not", () => {
    const first = tap({ row: row(20000), cardId: "pm_1" }) as { id: string };
    setSession({ guestId: null });
    setSession({ guestId: "g1" });
    expect(heldNow()).toMatchObject({ guestId: "g1", requestId: first.id });
    expect(tap({ row: row(20000), cardId: "pm_2" })).toMatchObject({ id: first.id });
    buyAttempts.end(KEY, "another");
    expect(buyAttempts.take(KEY, () => "new").id).toBe(first.id);
    buyAttempts.end(KEY, first.id);
    heldSpecials.end(first.id);
    expect(tap({ row: row(20000), cardId: "pm_1" })).not.toMatchObject({ id: first.id });
    expect(specialAttemptKey({ guestId: "g2", placeId: "pl", voucher: "special_small" })).not.toBe(KEY);
  });
});

test("a send is lost whenever it may have reached the server", () => {
  expect(sendEnd(refusal("timeout", "reconcile-first"))).toBe("lost");
  // The server released it before asking the bank: a sure answer.
  expect(sendEnd(refusal("card_failed", "reconcile-first"))).toBe("refused");
  expect(sendEnd(new Error("unknown"))).toBe("lost");
  expect(sendEnd(refusal("special_sold_out"))).toBe("refused");
});

test("only a refusal given after looking for the purchase says there is none", () => {
  for (const code of ["special_sold_out", "special_off", "price_changed"]) expect(foundNoPurchase(code)).toBe(true);
  for (const code of ["card_not_found", "in_progress", "http_404", "card_failed", null]) expect(foundNoPurchase(code)).toBe(false);
});

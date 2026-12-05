import { buyAttemptKey, buyAttempts, buyStatusEnd } from "./buy-attempt";

// MESITA-5645 (money): "processing" is not bought. An undecided purchase
// keeps its request id, so a second tap, also after the buy screen was left,
// replays the same purchase and never starts a second one.

const KEY = buyAttemptKey({ placeId: "place-1", voucher: "voucher_1000", cardId: "pm_1", priceCents: 100_000 });
let n = 0;
const newId = () => `id-${++n}`;

afterEach(() => buyAttempts.end(KEY));

test("only paid is bought; under review and still at the bank keep waiting", () => {
  expect(buyStatusEnd("paid")).toBe("bought");
  expect(buyStatusEnd("failed")).toBe("failed");
  expect(buyStatusEnd("expired")).toBe("failed");
  expect((["processing", "requires_action", "unknown"] as const).map(buyStatusEnd)).toEqual(["waiting", "waiting", "waiting"]);
});

test("a second tap for the same voucher, card and price sends the same request id until the purchase ends", () => {
  const first = buyAttempts.take(KEY, newId);
  expect(first.tries).toBe(1);
  // The status reads ran out with the purchase undecided: nothing ended it.
  expect(buyStatusEnd("processing")).toBe("waiting");
  // The tap after it, on this screen or on a new one (the attempt is not the screen's).
  const second = buyAttempts.take(KEY, newId);
  expect(second.id).toBe(first.id);
  expect(second.tries).toBe(2);
  // Two taps at once take the same attempt too.
  expect([buyAttempts.take(KEY, newId).id, buyAttempts.take(KEY, newId).id]).toEqual([first.id, first.id]);
  // Paid, failed or refused for good: the next tap is a new purchase.
  buyAttempts.end(KEY);
  expect(buyAttempts.has(KEY)).toBe(false);
  expect(buyAttempts.take(KEY, newId).id).not.toBe(first.id);
});

test("another price, card, voucher or place is another purchase", () => {
  const base = { placeId: "place-1", voucher: "voucher_1000", cardId: "pm_1", priceCents: 100_000 };
  const keys = [base, { ...base, priceCents: 120_000 }, { ...base, cardId: "pm_2" }, { ...base, voucher: "voucher_200" }, { ...base, placeId: "place-2" }].map(buyAttemptKey);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys[0]).toBe(KEY);
});

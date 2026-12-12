import { readOrder } from "./read-order";

// MESITA-6785 (money): a late answer never puts an old total, or a bill the
// guest dropped, back on screen.

const sent = { state: "sent" };
const paid = { state: "paid" };

test("a read older than the last applied is dropped", () => {
  const order = readOrder();
  const first = order.start();
  const second = order.start();
  expect(order.take(second, sent)).toBe(true);
  expect(order.take(first, sent)).toBe(false);
  expect(order.missed(first)).toBe(false);
});

test("Paid is final: a late read never replaces it", () => {
  const order = readOrder();
  const a = order.start();
  expect(order.take(a, paid)).toBe(true);
  expect(order.take(order.start(), sent)).toBe(false);
  expect(order.take(order.start(), null)).toBe(false);
});

test("Not my bill starts over: nothing from before it applies", () => {
  const order = readOrder();
  const before = order.start();
  order.clear();
  expect(order.take(before, sent)).toBe(false);
  expect(order.take(order.start(), null)).toBe(true);
});

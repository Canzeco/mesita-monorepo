import { prepayNudge } from "./prepay-nudge";

// MESITA-6379 (money): the Prepay block never promises a bonus the guest
// cannot buy, nor one that lands after the table.
const H = 3600 * 1000;
const line = (price: number, bonus: number) => ({ price_cents: price, bonus_cents: bonus, bonus_after_sec: 3 * 3600 });
const money = {
  sell: ["voucher_200", "voucher_1000"],
  vouchers_on_sale: true,
  stock: { voucher_1000: { state: "sold_out", max_qty: 0 } },
  catalog: { voucher_200: line(10000, 1000), voucher_1000: line(100000, 20000) },
} as never;

test("the best bonus skips a Sold out voucher", () => {
  expect(prepayNudge(money, 5 * H, 0)).toEqual({ pct: 10, beforeTable: true });
});

test("a table inside the bonus wait gets the next-visit words", () => {
  expect(prepayNudge(money, 2 * H, 0)).toEqual({ pct: 10, beforeTable: false });
});

test("a place selling nothing shows no block", () => {
  expect(prepayNudge({ ...(money as object), vouchers_on_sale: false } as never, 5 * H, 0)).toBeNull();
  expect(prepayNudge(undefined, 5 * H, 0)).toBeNull();
});

test("every voucher Sold out shows no block", () => {
  const stock = { voucher_200: { state: "sold_out", max_qty: 0 }, voucher_1000: { state: "sold_out", max_qty: 0 } };
  expect(prepayNudge({ ...(money as object), stock } as never, 5 * H, 0)).toBeNull();
});

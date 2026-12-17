import type { VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";

import { linesTotal, payPick, qtyParam } from "./pay-pick";

const line = (price: number, bonus: number): VoucherCatalogLine => ({ price_cents: price, bonus_cents: bonus, credit_cents: price + bonus, available_after_sec: 0, bonus_after_sec: 10800 });
const catalog: Partial<Record<VoucherKey, VoucherCatalogLine>> = {
  voucher_200: line(20000, 2000),
  voucher_1000: line(100000, 15000),
};
const all = () => true;

// MESITA-6373: money. The Pay button names the very offer the buy screen opens.
test("the pick names its own offer and that offer's amounts", () => {
  expect(payPick("voucher_1000", catalog, "mxn", all)).toMatchObject({ key: "voucher_1000", qty: 1, pay: "MX$1,000", get: "MX$1,150" });
  expect(payPick("voucher_200", catalog, "mxn", all)).toMatchObject({ key: "voucher_200", qty: 1, pay: "MX$200", get: "MX$220" });
});

test("nothing picked, a locked offer, or one with no catalog line: no button amounts", () => {
  expect(payPick(null, catalog, "mxn", all)).toBeNull();
  expect(payPick("voucher_1000", catalog, "mxn", (key) => key !== "voucher_1000")).toBeNull();
  expect(payPick("voucher_5000", catalog, "mxn", all)).toBeNull();
});

// MESITA-7238: money. The button, the checkout and the charge are one quantity.
test("the quantity multiplies the amounts and never passes five or the place's room", () => {
  expect(payPick("voucher_200", catalog, "mxn", all, 5)).toMatchObject({ qty: 5, max: 5, pay: "MX$1,000", get: "MX$1,100" });
  expect(payPick("voucher_200", catalog, "mxn", all, 9)).toMatchObject({ qty: 5 });
  expect(payPick("voucher_200", catalog, "mxn", all, 5, 3)).toMatchObject({ qty: 3, max: 3, pay: "MX$600" });
  expect(linesTotal(line(200000, 40000), 5)).toMatchObject({ price_cents: 1000000, bonus_cents: 200000, credit_cents: 1200000 });
});

test("a quantity the address can't mean is one", () => {
  expect(["1", "5", "6", "0", "-2", "2.5", "x", undefined].map(qtyParam)).toEqual([1, 5, 1, 1, 1, 1, 1, 1]);
});

import type { VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";

import { payPick } from "./pay-pick";

const line = (price: number, bonus: number): VoucherCatalogLine => ({ price_cents: price, bonus_cents: bonus, credit_cents: price + bonus, available_after_sec: 0, bonus_after_sec: 10800 });
const catalog: Partial<Record<VoucherKey, VoucherCatalogLine>> = {
  voucher_200: line(20000, 2000),
  voucher_1000: line(100000, 15000),
};
const all = () => true;

// MESITA-6373: money. The Pay button names the very offer the buy screen opens.
test("the pick names its own offer and that offer's amounts", () => {
  expect(payPick("voucher_1000", catalog, "mxn", all)).toEqual({ key: "voucher_1000", pay: "MX$1,000", get: "MX$1,150" });
  expect(payPick("voucher_200", catalog, "mxn", all)).toEqual({ key: "voucher_200", pay: "MX$200", get: "MX$220" });
});

test("nothing picked, a locked offer, or one with no catalog line: no button amounts", () => {
  expect(payPick(null, catalog, "mxn", all)).toBeNull();
  expect(payPick("voucher_1000", catalog, "mxn", (key) => key !== "voucher_1000")).toBeNull();
  expect(payPick("voucher_5000", catalog, "mxn", all)).toBeNull();
});

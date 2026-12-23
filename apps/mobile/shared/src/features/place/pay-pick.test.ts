import { specialRows } from "@/generated/shared/lib/offers";
import type { SpecialOfferRow, VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";
import { placeMoneyFrom } from "@/generated/shared/place-to-detail";

import { linesTotal, payPick, qtyParam, specialPick } from "./pay-pick";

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

// MESITA-7727: money. A Special voucher is one unit, and only a listed row is ever a pick.
describe("a Special voucher as the pick", () => {
  const row = (voucher: "special_small" | "special_big", over: Partial<SpecialOfferRow> = {}): SpecialOfferRow => ({
    voucher, price_cents: 20000, bonus_cents: 6666, credit_cents: 26666, available_after_sec: 0, left_count: 75, on_sale: true, reason: null, max_qty: 1, ...over,
  });

  test("is always one unit at the row's own amounts", () => {
    expect(specialPick("special_small", [row("special_small")], "mxn")).toMatchObject({ key: "special_small", qty: 1, max: 1, pay: "MX$200", total: { price_cents: 20000, credit_cents: 26666 } });
  });

  test("with no Special row from the server there is nothing to pick or draw", () => {
    expect(specialRows(undefined)).toEqual([]);
    expect(specialRows(placeMoneyFrom({ charges_enabled: true, sell: ["voucher_200"] }))).toEqual([]);
    expect(specialPick("special_small", [], "mxn")).toBeNull();
    // A Special key never enters the Standard lists, even if a server sent it there.
    expect(placeMoneyFrom({ charges_enabled: true, sell: ["voucher_200", "special_small"] })?.sell).toEqual(["voucher_200"]);
  });

  test("a row that is sold out, off, or past the guest's own limit is never the pick", () => {
    const money = placeMoneyFrom({
      charges_enabled: true,
      special: { offers: [
        { ...row("special_small"), left_count: 0, on_sale: false, reason: "sold_out", max_qty: 0 },
        { ...row("special_big"), price_cents: 200000, bonus_cents: 66660, credit_cents: 266660, left_count: 3 },
        { voucher: "voucher_200", price_cents: 1, bonus_cents: 1, credit_cents: 2, available_after_sec: 0, on_sale: true, max_qty: 1 },
      ] },
    });
    expect(specialRows(money).map((r) => [r.voucher, r.left_count])).toEqual([["special_big", 3]]);
    expect(specialPick("special_small", specialRows(money), "mxn")).toBeNull();
    expect(specialPick("special_big", [row("special_big", { max_qty: 0 })], "mxn")).toBeNull();
  });
});

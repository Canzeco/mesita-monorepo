import { voucherLines } from "./hub";

const at = "2026-11-30T12:00:00.000Z";
const place = { place_id: "p1", place: { name: "Casa" }, currency: "mxn" };

test("a bonus folds into its voucher and a refunded voucher reads Refunded, in the catalog's words", () => {
  const lines = voucherLines([
    {
      ...place,
      entries: [
        { kind: "voucher", amount_cents: 10000, at, pending: false, purchase_id: "u1" },
        { kind: "bonus", amount_cents: 3000, at, pending: true, purchase_id: "u1" },
        { kind: "voucher", amount_cents: 5000, at: "2026-11-29T12:00:00.000Z", pending: false, purchase_id: "u2" },
        { kind: "reversal", amount_cents: -5000, at, pending: false, purchase_id: "u2", payment_id: null },
      ],
    },
  ]);
  expect(lines.map((l) => [l.entryKey.split(".")[0], l.state.label])).toEqual([
    ["voucher", "Paid, bonus pending"],
    ["voucher", "Refunded"],
  ]);
});

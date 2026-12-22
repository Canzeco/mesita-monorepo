import { setSession } from "@/features/auth";
import type { SpecialOfferRow } from "@/generated/shared/place-detail";

import { type HeldSpecial, heldSpecials, withHeldRows } from "./held-special";

const row: SpecialOfferRow = {
  voucher: "special_small",
  price_cents: 20000,
  bonus_cents: 6666,
  credit_cents: 26666,
  available_after_sec: 0,
  left_count: 1,
  on_sale: true,
  reason: null,
  max_qty: 1,
};
const one: HeldSpecial = { guestId: "g1", placeId: "pl", row, key: "k", requestId: "r1", cardId: "pm", purchaseId: "p1", charged: null };

beforeEach(() => setSession({ guestId: "g1" }));
afterEach(() => heldSpecials.end("k"));

// MESITA-7727: money. The last unit is held by the guest's own purchase, so
// the server lists nothing; the guest must still reach that payment.
test("a held purchase keeps its row while the server lists none, and one per voucher", () => {
  heldSpecials.hold({ ...one, purchaseId: null });
  heldSpecials.hold(one);
  expect(heldSpecials.all()).toEqual([one]);
  expect(withHeldRows([], heldSpecials.all())).toEqual([{ ...row, left_count: null }]);
  const big: SpecialOfferRow = { ...row, voucher: "special_big" };
  expect(withHeldRows([{ ...row, max_qty: 0 }, big], heldSpecials.all())).toEqual([{ ...row, left_count: null }, big]);
  heldSpecials.end("k");
  expect(heldSpecials.all()).toEqual([]);
});

// MESITA-7727: auth. Another guest never sees, or pays on, this one's purchase.
test("a held purchase is gone when its guest signs out, and a late answer keeps nothing", () => {
  heldSpecials.hold(one);
  setSession({ guestId: null });
  expect(heldSpecials.all()).toEqual([]);
  heldSpecials.hold(one);
  setSession({ guestId: "g2" });
  heldSpecials.hold(one);
  expect(heldSpecials.all()).toEqual([]);
});

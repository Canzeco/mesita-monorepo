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
const one: HeldSpecial = { guestId: "g1", placeId: "pl", row, key: "k", requestId: "r1", cardId: "pm", purchaseId: "p1", charged: null, unanswered: 0, unlocked: false };

beforeEach(() => setSession({ guestId: "g1" }));
afterEach(() => heldSpecials.end("r1"));

// MESITA-7727: money. The last unit is held by the guest's own purchase, so
// the server lists nothing; the guest must still reach that payment.
test("a held purchase keeps its row while the server lists none, and one per voucher", () => {
  heldSpecials.hold({ ...one, purchaseId: null });
  heldSpecials.hold(one);
  expect(heldSpecials.all()).toEqual([one]);
  expect(withHeldRows([], heldSpecials.all())).toEqual([{ ...row, left_count: null }]);
  const big: SpecialOfferRow = { ...row, voucher: "special_big" };
  expect(withHeldRows([{ ...row, max_qty: 0 }, big], heldSpecials.all())).toEqual([{ ...row, left_count: null }, big]);
  heldSpecials.end("r1");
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

const { purchaseId: _p, charged: _c, unanswered: _u, unlocked: _l, ...sent } = one;

// MESITA-7727: money. One refusal never proves an earlier send opened nothing.
test("a refused send lets the purchase go only when no other send of it is unknown", () => {
  heldSpecials.send(sent);
  expect(heldSpecials.refused("r1", true)).toBeUndefined();
  expect(heldSpecials.all()).toEqual([]);

  heldSpecials.send(sent);
  heldSpecials.send(sent);
  expect(heldSpecials.of("r1")).toMatchObject({ unanswered: 2, unlocked: false });
  expect(heldSpecials.refused("r1", true)).toMatchObject({ requestId: "r1", purchaseId: null, unanswered: 1, unlocked: true });
  // Refused, it follows the server's list; sent again, it is locked again.
  expect(withHeldRows([], heldSpecials.all())).toEqual([]);
  heldSpecials.send({ ...sent, cardId: "pm_2" });
  expect(heldSpecials.of("r1")).toMatchObject({ cardId: "pm_2", unanswered: 2, unlocked: false });

  // The first send is answered: a later refusal changes nothing.
  heldSpecials.known("r1", "p1", null);
  expect(heldSpecials.refused("r1", true)).toMatchObject({ purchaseId: "p1", unlocked: false });
});

test("a late answer never brings back a purchase that ended, nor ends the one after it", () => {
  heldSpecials.send(sent);
  heldSpecials.end("r1");
  heldSpecials.known("r1", "p1", null);
  expect(heldSpecials.all()).toEqual([]);
  heldSpecials.send({ ...sent, requestId: "r2" });
  heldSpecials.end("r1");
  expect(heldSpecials.refused("r1", true)).toBeUndefined();
  expect(heldSpecials.all()).toMatchObject([{ requestId: "r2", unanswered: 1 }]);
  heldSpecials.end("r2");
});

import { canRemoveCard, heldByCurrency, refundPath, shownBalances, toWallet, type WalletRead } from "./api";

// Delete account shows this before an irreversible close (MESITA-5989):
// every place's Available and Pending, one total per currency, never a
// peso and a dollar added together.
const balance = (currency: string, available_cents: number, pending_cents: number) => ({
  place_id: "p",
  place: null,
  currency,
  balance_cents: available_cents + pending_cents,
  available_cents,
  pending_cents,
  spendable_cents: available_cents,
  offers: null,
  entries: [],
});

test("credit held is summed per currency across every place, pending included", () => {
  expect(
    heldByCurrency({ balances: [balance("mxn", 10000, 3000), balance("usd", 500, 0), balance("MXN", 2000, 0)] }),
  ).toEqual([
    { currency: "mxn", cents: 15000 },
    { currency: "usd", cents: 500 },
  ]);
});

test("no balances holds nothing", () => {
  expect(heldByCurrency({ balances: [] })).toEqual([]);
});

// MESITA-7124: credit locked when the place's Commerce account ended is in no
// balance, so a card that holds only that must still show and never be removed.
test("a card with only locked credit shows its amount and cannot be removed", () => {
  const locked = { ...balance("mxn", 0, 0), pinned: true, locked: { amount_cents: 19000, since: "2026-12-16T00:00:00Z", refund_ids: ["r1"], not_recovered: false } };
  expect(shownBalances([locked])).toHaveLength(1);
  const [card] = toWallet({ balances: [locked], sent_links: [], gifts: [], purchases: [], refunds: [], can_send: true, test_mode: false, checkout_copy: null } as WalletRead).cards;
  expect(card.lockedCents).toBe(19000);
  expect(refundPath(card.refundIds)).toBe("/tickets/refund?id=r1");
  expect(canRemoveCard(card)).toBe(false);
  expect(heldByCurrency({ balances: [locked] })).toEqual([{ currency: "mxn", cents: 0 }]);
});

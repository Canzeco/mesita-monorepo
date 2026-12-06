import { heldByCurrency } from "./api";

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

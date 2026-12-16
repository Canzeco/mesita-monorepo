import { moneyLines, purchaseSchema, stateKey, type PartnerTotals } from "./partners";

// Referrals shows money (MESITA-7132): every amount is the server's, read by
// state, and nothing promises a payment while bank payouts are closed.

const totals = (over: Partial<PartnerTotals> = {}): PartnerTotals => ({
  currency: "usd",
  clearing_cents: 0,
  on_hold_cents: 0,
  needs_bank_cents: 0,
  ready_cents: 0,
  problem_cents: 0,
  on_its_way_cents: 0,
  paid_cents: 0,
  owed_back_cents: 0,
  ...over,
});

test("bank payouts closed: what could be paid reads as kept, never as ready or as asking for a bank account", () => {
  const t = totals({ clearing_cents: 100, needs_bank_cents: 4_000, ready_cents: 1_000 });
  expect(moneyLines(t, false)).toEqual([
    { key: "mePartners.stateClearing", cents: 100, currency: "USD" },
    { key: "mePartners.stateKept", cents: 5_000, currency: "USD" },
  ]);
  expect([stateKey("needs_bank", false), stateKey("ready", false)]).toEqual(["mePartners.stateKept", "mePartners.stateKept"]);
});

test("bank payouts open: each state is its own line, and what is owed back is said", () => {
  const t = totals({ needs_bank_cents: 4_000, on_its_way_cents: 2_000, paid_cents: 9_000, owed_back_cents: 500 });
  expect(moneyLines(t, true).map((l) => [l.key, l.cents])).toEqual([
    ["mePartners.stateNeedsBank", 4_000],
    ["mePartners.stateOnItsWay", 2_000],
    ["mePartners.statePaid", 9_000],
    ["mePartners.sumOwedBack", 500],
  ]);
});

test("a purchase from a server that sends no state reads as clearing, never as paid", () => {
  const p = purchaseSchema.parse({ id: "p", amount_paid_cents: 900_000, commission_cents: 270_000, currency: "mxn" });
  expect(p.state).toBe("clearing");
});

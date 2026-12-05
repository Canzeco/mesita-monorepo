import { describe, expect, it } from "vitest";
import { commissionCounts, commissionTotals } from "@/lib/api/partners";

// MESITA-5788: the partner console's commission total is money the partner
// reads as theirs. A reversed commission (reversed, owed_back) or one never
// due (void) must not count, and currencies are never added together.
describe("commissionTotals", () => {
  it("counts only commissions on their way or paid, per currency", () => {
    expect(
      commissionTotals([
        { commission_cents: 270_000, currency: "mxn", status: "transferred" },
        { commission_cents: 30_000, currency: "mxn", status: "pending" },
        { commission_cents: 90_000, currency: "mxn", status: "reversed" },
        { commission_cents: 45_000, currency: "mxn", status: "owed_back" },
        { commission_cents: 12_000, currency: "mxn", status: "void" },
        { commission_cents: 870, currency: "usd", status: "transferred" },
      ]),
    ).toEqual([
      { currency: "MXN", cents: 300_000 },
      { currency: "USD", cents: 870 },
    ]);
  });

  it("shows a currency whose every commission was reversed as zero, not as paid", () => {
    expect(commissionTotals([{ commission_cents: 2_700, currency: "usd", status: "reversed" }])).toEqual([
      { currency: "USD", cents: 0 },
    ]);
    expect(commissionCounts("reversed")).toBe(false);
    expect(commissionCounts("owed_back")).toBe(false);
  });

  it("is empty for no purchases", () => {
    expect(commissionTotals([])).toEqual([]);
  });
});

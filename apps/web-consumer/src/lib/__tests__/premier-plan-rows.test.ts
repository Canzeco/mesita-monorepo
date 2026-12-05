// MESITA-5747 (money): the Upgrade page sells only what the server sells
// next, at the server's amount, and never the same thing twice.
import { describe, expect, it } from "vitest";
import {
  currentPlan,
  packPrice,
  planRows,
  type PlaceBoost,
  type RefillPack,
} from "@/lib/api/boost";

const PRO_END = "2027-06-20T00:00:00.000Z";

function pack(tier: 1 | 2, over: Partial<RefillPack> = {}): RefillPack {
  return {
    tier,
    days: 365,
    price_cents: tier === 1 ? 99_00 : 999_00,
    currency: "USD",
    available: true,
    ...over,
  };
}

function read(over: Partial<PlaceBoost>): PlaceBoost {
  return {
    level: 0,
    plans: true,
    signed_in: true,
    refill: [],
    subscription: null,
    packs: [],
    ...over,
  };
}

const proRow = {
  tier: 1,
  starts_at: "2026-06-20T00:00:00.000Z",
  ends_at: PRO_END,
  source: "purchase" as const,
};
const maxRow = { ...proRow, tier: 2 };

describe("planRows", () => {
  it("no plan: today's two purchases at their prices", () => {
    const rows = planRows(
      read({
        packs: [
          pack(1, { kind: "new", ends_at: "x" }),
          pack(2, { kind: "new", ends_at: "y" }),
        ],
      }),
    );
    expect(
      rows.map((r) => [r.tier, r.kind, r.buyable, packPrice(r.pack)]),
    ).toEqual([
      [1, "new", true, "US$99"],
      [2, "new", true, "US$999"],
    ]);
  });

  it("Pro: the upgrade for the server's difference first, ending on the same date, then the renewal", () => {
    const boost = read({
      level: 1,
      refill: [proRow],
      packs: [
        pack(1, { kind: "renew", ends_at: "2028-06-19T00:00:00.000Z" }),
        pack(2, {
          kind: "upgrade",
          price_cents: 49_315,
          days: 200,
          ends_at: PRO_END,
        }),
      ],
    });
    expect(currentPlan(boost)).toEqual({ tier: 1, ends_at: PRO_END });
    const rows = planRows(boost);
    expect(rows.map((r) => r.kind)).toEqual(["upgrade", "renew"]);
    expect(packPrice(rows[0].pack)).toBe("US$493.15");
    expect(rows[0].pack.ends_at).toBe(PRO_END);
  });

  it("Max: no Pro row, whatever the server answers for Pro", () => {
    const refused = planRows(
      read({
        level: 2,
        refill: [maxRow],
        packs: [
          pack(1, { available: false, code: "downgrade" }),
          pack(2, { kind: "renew" }),
        ],
      }),
    );
    expect(refused.map((r) => [r.tier, r.kind])).toEqual([[2, "renew"]]);
    const sold = planRows(
      read({
        level: 2,
        refill: [maxRow],
        packs: [pack(1, { kind: "new" }), pack(2, { kind: "renew" })],
      }),
    );
    expect(sold.map((r) => r.tier)).toEqual([2]);
  });

  it("a renewal already queued is a row with no button", () => {
    const rows = planRows(
      read({
        level: 2,
        refill: [maxRow],
        packs: [
          pack(1, { available: false, code: "downgrade" }),
          pack(2, { available: false, code: "cap_reached" }),
        ],
      }),
    );
    expect(rows).toEqual([
      expect.objectContaining({ tier: 2, kind: "renew", buyable: false }),
    ]);
  });

  it("never sells a pack the server did not price", () => {
    const rows = planRows(read({ packs: [pack(1), pack(2)] }));
    expect(rows.every((r) => !r.buyable)).toBe(true);
  });
});

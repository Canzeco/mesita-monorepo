// Money (MESITA-3306; MESITA-4823): waiters send the bills; no waiter codes
// since MESITA-5464. Since MESITA-4752 cash, card
// and credits are always accepted at the visit: the page asks nothing about
// them (cash_payments is on for every place, migration 20261123163000).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PANEL = readFileSync(join(__dirname, "PaymentsPanel.tsx"), "utf8");

describe("cash on Payments", () => {
  it("never lets an owner turn cash off (it is always accepted)", () => {
    expect(PANEL).not.toContain('flip("cash_payments"');
    expect(PANEL).not.toContain('key: "cash_payments"');
  });
});

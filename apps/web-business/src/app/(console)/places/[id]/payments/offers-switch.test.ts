// Money (MESITA-5134): the rates are Mesita's, fixed for every place; each
// offer (Welcome, Small, Medium, Big; Cashback off since MESITA-5145) is its own switch, one key a
// call, and no number on this page can be edited. The retired cashback door
// has no caller. Under the MVP test rule: unwanted money writes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OFFER_KEYS } from "@/lib/offers-state";

const PANEL = readFileSync(join(__dirname, "PaymentsPanel.tsx"), "utf8");
const API = readFileSync(join(__dirname, "../../../../../lib/business-api.ts"), "utf8");

describe("the offer switches", () => {
  it("are the four vouchers, each its own key; cashback is no switch", () => {
    expect([...OFFER_KEYS]).toEqual(["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"]);
    expect(PANEL).not.toContain('key: "loyalty_cards"');
    expect(PANEL).toContain("setPlacePayment(placeId, key as PaymentKey, enabled)");
    expect(API).not.toContain('key: "offers"');
  });

  it("has no caller of the retired cashback door, and no editable number", () => {
    expect(API).not.toMatch(/set-cashback/);
    expect(PANEL).not.toContain("setPlaceCashback");
    expect(PANEL).not.toContain("<input");
    expect(PANEL).not.toContain("segments(");
  });

  it("refetches on an unknown outcome instead of turning the switch back", () => {
    expect(PANEL).toContain('const refused = (r: { code?: string | null }) => !!r.code && r.code !== "internal";');
    expect(PANEL).toMatch(/if \(refused\(r\)\) return setError\(r\.error\);\s*\n\s*\/\/[^\n]*\n\s*const now = await refetch\(\);/);
    expect(PANEL).toContain("if (now && now.settings[key] === enabled) return;");
  });
});

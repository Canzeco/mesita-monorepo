// Money (MESITA-5134): the rates are Mesita's, fixed for every place; each
// offer (Welcome, Small, Medium, Big; Cashback off since MESITA-5145) is its own switch, one key a
// call, and no number on this page can be edited. The retired cashback door
// has no caller. Under the MVP test rule: unwanted money writes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OFFER_KEYS, PAY_BILL_KEY, payBillSwitch } from "@/lib/offers-state";
import type { PaymentSettings } from "@/lib/business-api";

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

// MESITA-5605 (Pato, 2026-12-04: "Pay Bill is switchable per place"): one
// switch on Visit Checkout, stored in `cash_payments`, under Mesita's
// `admin_pay_off`. It replaces waiter-charge.test.ts, which pinned that cash
// had no switch (MESITA-4752). Live config: an unwanted write.
describe("the Pay Bill switch", () => {
  const ON = { cash_payments: true } as PaymentSettings;

  it("is the one stored key, saved through the same one-key door as the offers", () => {
    expect(PAY_BILL_KEY).toBe("cash_payments");
    expect(OFFER_KEYS as readonly string[]).not.toContain(PAY_BILL_KEY);
    expect(PANEL).toContain("void setOffer(PAY_BILL_KEY, true)");
    expect(PANEL).toContain("setAskingOff(PAY_BILL_KEY)");
    // One switch for Pay Bill; no second caller of the set door.
    expect(PANEL.match(/<Switch\b/g)).toHaveLength(2);
    expect(PANEL.match(/setPlacePayment\(/g)).toHaveLength(1);
  });

  it("reads the owner's switch, and Off and locked under Mesita's", () => {
    expect(payBillSwitch(ON)).toEqual({ on: true, byMesita: false });
    expect(payBillSwitch({ ...ON, cash_payments: false })).toEqual({ on: false, byMesita: false });
    expect(payBillSwitch({ ...ON, admin_pay_off: true })).toEqual({ on: false, byMesita: true });
    expect(payBillSwitch({ ...ON, admin_pay_off: false })).toEqual({ on: true, byMesita: false });
    // Mesita's voucher switch is another one.
    expect(payBillSwitch({ ...ON, admin_vouchers_off: true })).toEqual({ on: true, byMesita: false });
    expect(PANEL).toContain("pending={pending || payBill.byMesita}");
  });

  it("is disabled for an account that cannot edit the place", () => {
    expect(PANEL).toContain("const pending = !canEdit || busy !== null;");
  });
});

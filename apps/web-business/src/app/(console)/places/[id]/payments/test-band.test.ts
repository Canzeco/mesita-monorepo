// Money (MESITA-3303): while Stripe is in test mode Business › Payments wears
// the one TestBand, so an owner never reads a test sale as money. A
// legal/money guard under the MVP test rule, not a layout pin.
// MESITA-6029: the decisions are @/lib/offers-switch's functions, tested as
// such, never as the panel's source text.
import { describe, expect, it } from "vitest";
import { offersSaleState, offersTestBand } from "@/lib/offers-switch";
import { CONSOLE_CATALOGS } from "@/i18n/catalogs";
import type { PaymentSettings } from "@/lib/business-api";

describe("Payments in test mode", () => {
  it("wears the TestBand exactly when the server says test_mode", () => {
    expect(offersTestBand({ test_mode: true })).toBe(true);
    expect(offersTestBand({ test_mode: false })).toBe(false);
  });

  it("tells which switched-on vouchers are not for sale by the shared money rule", () => {
    const on = { stripe_payments: true, prepayments: true, voucher_200: true } as unknown as PaymentSettings;
    expect(offersSaleState(on, { charges_enabled: false }).vouchers_on_sale).toBe(false);
    expect(offersSaleState({ ...on, admin_vouchers_off: true }, { charges_enabled: true }).vouchers_on_sale).toBe(false);
  });

  it("keeps the fee rates out of the TestBand (MESITA-3307)", () => {
    for (const catalog of Object.values(CONSOLE_CATALOGS)) {
      const band = (catalog.offers as { testBand: string }).testBand;
      expect(band).toBeTruthy();
      expect(band).not.toMatch(/%|fee|comisi|taxa/i);
    }
  });
});

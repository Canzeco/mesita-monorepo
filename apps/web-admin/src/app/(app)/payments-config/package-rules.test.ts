// MESITA-5586: the screen names a broken price rule before a save. The rules
// are the server's; this pins that the screen refuses what the save door and
// the database refuse (above all a price past Stripe's charge limit), in the
// same words, from the limits the server sends.
import { describe, expect, it } from "vitest";
import { priceLimitsText, readPriceConfig, readPriceLimits, samePrices, voucherPriceErrors, type VoucherPriceConfig, type VoucherPriceLimits } from "./package-rules";

const LIMITS: VoucherPriceLimits = { base_min_cents: 100, base_max_cents: 1_000_000, mult_max: 1000, price_max_cents: 99_999_999, base_floor_cents: { mxn: 1000, usd: 50, cad: 50 } };
const SEED: VoucherPriceConfig = {
  voucher_base_cents: { mxn: 10000, usd: 500, cad: 500 },
  welcome_price_mult: 1,
  small_price_mult: 1,
  medium_price_mult: 10,
  big_price_mult: 100,
};

describe("voucher price rules (MESITA-5586)", () => {
  it("today's prices save", () => {
    expect(voucherPriceErrors(SEED, LIMITS)).toEqual({});
  });

  it("a price at Stripe's limit saves; one cent more is named beside the multiplier that makes it", () => {
    // 99,999,999 = 729,927 × 137.
    const exact = { ...SEED, voucher_base_cents: { ...SEED.voucher_base_cents, mxn: 729_927 }, big_price_mult: 137 };
    expect(voucherPriceErrors(exact, LIMITS)).toEqual({});
    const over = { ...exact, voucher_base_cents: { ...exact.voucher_base_cents, mxn: 729_928 } };
    expect(voucherPriceErrors(over, LIMITS)).toEqual({
      big_price_mult: "Big in MXN would cost MX$1,000,001.36: a price must be at most MX$999,999.99, the most Stripe charges.",
    });
  });

  it("the cap holds for every currency and for Welcome, which is outside the size ladder", () => {
    expect(voucherPriceErrors({ ...SEED, voucher_base_cents: { mxn: 10000, usd: 1_000_000, cad: 500 } }, LIMITS).big_price_mult).toMatch(/^Big in USD would cost US\$1,000,000: a price must be at most US\$999,999\.99/);
    expect(voucherPriceErrors({ ...SEED, voucher_base_cents: { mxn: 10000, usd: 500, cad: 200_000 }, welcome_price_mult: 1000 }, LIMITS).welcome_price_mult).toMatch(
      /^Welcome in CAD would cost CA\$2,000,000:/,
    );
  });

  it("the ranges and the ladder are named, each beside its own number", () => {
    expect(voucherPriceErrors({ ...SEED, voucher_base_cents: { ...SEED.voucher_base_cents, mxn: 99 } }, LIMITS)).toEqual({
      "base:mxn": "The MXN base price must be between MX$10, the least Stripe charges, and MX$10,000.",
    });
    expect(voucherPriceErrors({ ...SEED, big_price_mult: 1001 }, LIMITS).big_price_mult).toBe("Big's multiplier must be a whole number between 1 and 1000.");
    expect(voucherPriceErrors({ ...SEED, small_price_mult: 11 }, LIMITS)).toEqual({ small_price_mult: "Small's multiplier must be at most Medium's." });
    expect(voucherPriceErrors({ ...SEED, medium_price_mult: 101 }, LIMITS)).toEqual({ medium_price_mult: "Medium's multiplier must be at most Big's." });
  });

  it("reads the server's stored prices and limits; anything else keeps the card read-only", () => {
    expect(readPriceConfig({ ...SEED, returning_bps: 500 })).toEqual(SEED);
    expect(readPriceConfig(null)).toBeNull();
    expect(readPriceConfig({ returning_bps: 500 })).toBeNull();
    expect(readPriceConfig({ ...SEED, big_price_mult: "100" })).toBeNull();
    expect(readPriceConfig({ ...SEED, voucher_base_cents: { mxn: "10000" } })).toBeNull();
    expect(readPriceLimits(LIMITS)).toEqual(LIMITS);
    expect(readPriceLimits({ ...LIMITS, price_max_cents: undefined })).toBeNull();
    // MESITA-5634: an older server sends no floor; the range's minimum stands.
    expect(readPriceLimits({ ...LIMITS, base_floor_cents: undefined })).toEqual({ ...LIMITS, base_floor_cents: {} });
    expect(readPriceLimits(undefined)).toBeNull();
  });

  it("a base below Stripe's minimum charge is named beside its currency; the minimum itself saves (MESITA-5634)", () => {
    const mxn = (cents: number) => ({ ...SEED, voucher_base_cents: { ...SEED.voucher_base_cents, mxn: cents } });
    expect(voucherPriceErrors(mxn(999), LIMITS)).toEqual({ "base:mxn": "The MXN base price must be between MX$10, the least Stripe charges, and MX$10,000." });
    expect(voucherPriceErrors(mxn(1000), LIMITS)).toEqual({});
    // USD's minimum charge (0.50) is under the range's 1.00: the range speaks.
    expect(voucherPriceErrors({ ...SEED, voucher_base_cents: { ...SEED.voucher_base_cents, usd: 99 } }, LIMITS)).toEqual({
      "base:usd": "The USD base price must be between US$1 and US$10,000.",
    });
  });

  it("a base's error names the same minimum as the footnote under the table (MESITA-5889)", () => {
    const mins = { mxn: "MX$10", usd: "US$1", cad: "CA$1" } as const;
    for (const [cur, min] of Object.entries(mins)) {
      const error = voucherPriceErrors({ ...SEED, voucher_base_cents: { ...SEED.voucher_base_cents, [cur]: 1 } }, LIMITS)[`base:${cur}`];
      expect(error, cur).toMatch(new RegExp(`between ${min.replace("$", "\\$")}[, ]`));
      expect(priceLimitsText([cur], LIMITS), cur).toMatch(new RegExp(`^Base prices: ${min.replace("$", "\\$")} to `));
    }
  });

  it("an answer that does not carry the prices sent is not a save", () => {
    expect(samePrices(SEED, { ...SEED })).toBe(true);
    expect(samePrices(SEED, { ...SEED, big_price_mult: 50 })).toBe(false);
    expect(samePrices(SEED, { ...SEED, voucher_base_cents: { ...SEED.voucher_base_cents, cad: 600 } })).toBe(false);
    expect(samePrices(SEED, { ...SEED, voucher_base_cents: { mxn: 10000, usd: 500 } })).toBe(false);
  });
});

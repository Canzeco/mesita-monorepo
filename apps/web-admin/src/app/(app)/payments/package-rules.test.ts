// The server's stored voucher prices and limits are read strictly: anything
// else keeps the card read-only (MESITA-5586, MESITA-5634).
import { describe, expect, it } from "vitest";
import { readPriceConfig, readPriceLimits, type VoucherPriceConfig, type VoucherPriceLimits } from "./package-rules";

const LIMITS: VoucherPriceLimits = { base_min_cents: 100, base_max_cents: 1_000_000, mult_max: 1000, price_max_cents: 99_999_999, base_floor_cents: { mxn: 1000, usd: 50, cad: 50 } };
const SEED: VoucherPriceConfig = {
  voucher_base_cents: { mxn: 10000, usd: 500, cad: 500 },
  small_price_mult: 1,
  medium_price_mult: 10,
  big_price_mult: 100,
};

describe("voucher price reads (MESITA-5586)", () => {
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
});

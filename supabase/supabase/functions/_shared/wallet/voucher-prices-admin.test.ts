// MESITA-5586: admin-voucher-prices-get answers what is STORED (the base per
// currency and the four multipliers), beside the prices they compute to.
// Before, `multiplier` was derived from the MXN prices and the base was not
// answered at all, so Admin could not edit either.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { adminVoucherPrices } from "./voucher-prices-admin.ts";
import { VOUCHER_PRICE_CENTS, VOUCHER_PRICE_MAX_CENTS } from "./money.ts";

const SEED_ROW = {
  welcome_bps: 0,
  returning_bps: 500,
  welcome_bonus_bps: 5000,
  small_bonus_bps: 1000,
  medium_bonus_bps: 1500,
  big_bonus_bps: 5000,
  preview_order: ["voucher_welcome", "voucher_1000", "voucher_200", "voucher_5000"],
  voucher_fee_min_bps: 500,
  voucher_fee_max_bps: 500,
  voucher_fee_bps: 500,
  voucher_base_cents: { mxn: 10000, usd: 500, cad: 500 },
  welcome_price_mult: 1,
  small_price_mult: 1,
  medium_price_mult: 10,
  big_price_mult: 100,
};

function fakeAdmin(row: Record<string, unknown> | null, priceError?: { code: string; message: string }) {
  return {
    from: () => ({
      select: (cols: string) => ({
        eq: () => ({
          maybeSingle: () =>
            Promise.resolve(priceError && cols.includes("voucher_base_cents") ? { data: null, error: priceError } : { data: row, error: null }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}

const priceOf = (out: Awaited<ReturnType<typeof adminVoucherPrices>>, key: string, cur: string) =>
  out.vouchers.find((v) => v.key === key)?.prices[cur]?.price_cents;

Deno.test("with today's stored values the answer is exactly today's prices, and it names the stored base and multipliers (MESITA-5586)", async () => {
  const out = await adminVoucherPrices(fakeAdmin(SEED_ROW));
  assertEquals(out.price_config, {
    voucher_base_cents: { mxn: 10000, usd: 500, cad: 500 },
    welcome_price_mult: 1,
    small_price_mult: 1,
    medium_price_mult: 10,
    big_price_mult: 100,
  });
  assertEquals(out.prices_stored, true);
  for (const v of out.vouchers) {
    for (const cur of ["mxn", "usd", "cad"]) assertEquals(v.prices[cur.toUpperCase()].price_cents, VOUCHER_PRICE_CENTS[cur][v.key], `${v.key} ${cur}`);
  }
  assertEquals(Object.fromEntries(out.vouchers.map((v) => [v.key, v.multiplier])), { voucher_welcome: 1, voucher_200: 1, voucher_1000: 10, voucher_5000: 100 });
  assertEquals(out.price_limits, {
    base_min_cents: 100,
    base_max_cents: 1_000_000,
    mult_max: 1000,
    price_max_cents: VOUCHER_PRICE_MAX_CENTS,
    // MESITA-5634: Stripe's minimum charge per selling currency.
    base_floor_cents: { mxn: 1000, usd: 50, cad: 50 },
  });
  // MESITA-5634: the stamp a price save sends back.
  assertEquals(out.price_stamp, "v1:mxn=10000,usd=500,cad=500:1,1,10,100");
});

Deno.test("a saved base and saved multipliers are answered as stored; each voucher's multiplier is its own, never one derived from MXN prices (MESITA-5586)", async () => {
  const out = await adminVoucherPrices(
    fakeAdmin({ ...SEED_ROW, voucher_base_cents: { mxn: 15000, usd: 700, cad: 600 }, welcome_price_mult: 2, small_price_mult: 3, medium_price_mult: 20, big_price_mult: 50 }),
  );
  assertEquals(out.price_config?.voucher_base_cents, { mxn: 15000, usd: 700, cad: 600 });
  // Small's own multiplier is 3: the old answer divided by Small's price and said 1.
  assertEquals(Object.fromEntries(out.vouchers.map((v) => [v.key, v.multiplier])), { voucher_welcome: 2, voucher_200: 3, voucher_1000: 20, voucher_5000: 50 });
  assertEquals(priceOf(out, "voucher_200", "MXN"), 45000);
  assertEquals(priceOf(out, "voucher_5000", "USD"), 35000);
  assertEquals(priceOf(out, "voucher_welcome", "CAD"), 1200);
  // The bonus rides on the stored price: Big +50% of US$350.
  assertEquals(out.vouchers.find((v) => v.key === "voucher_5000")?.prices.USD.credit_cents, 52500);
  assertEquals(out.currency_list.find((c) => c.code === "MXN")?.small, 450);
});

Deno.test("a failed price read answers no stored prices (the card stays read-only) and shows the code's prices (MESITA-5586)", async () => {
  const out = await adminVoucherPrices(fakeAdmin(SEED_ROW, { code: "XX000", message: "down" }));
  assertEquals(out.price_config, null);
  assertEquals(out.prices_stored, false);
  assertEquals(priceOf(out, "voucher_200", "MXN"), VOUCHER_PRICE_CENTS.mxn.voucher_200);
});

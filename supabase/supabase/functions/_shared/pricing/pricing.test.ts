// Admin › Pricing (MESITA-6354): the money rules the page saves through.
//   - Voucher prices are typed per currency, Small ≤ Medium ≤ Big, inside
//     Stripe's minimum and cap.
//   - Place and Premier prices are ONE US$ price each for every country
//     (MESITA-6388); a save that gives a country its own price is refused.
//   - The fee is locked: a save naming it writes nothing.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { typedVoucherPricesFrom, voucherPricesRuleBroken } from "../wallet/money.ts";
import {
  countryPricesRuleBroken,
  PRICE_KEY_NOT_DEFAULT,
  PLATFORM_PRICE_SEED,
  platformPricesFrom,
  premierPackCentsFor,
  readPlatformPrices,
  readPlatformPricesForCharge,
} from "./platform-prices.ts";
import { adminPricingSave, mergePlatformInput, mergeVoucherInput, type VoucherSection } from "./pricing-admin.ts";

const PRICES = {
  mxn: { voucher_200: 10000, voucher_1000: 100000, voucher_5000: 1000000 },
  usd: { voucher_200: 500, voucher_1000: 5000, voucher_5000: 50000 },
  cad: { voucher_200: 500, voucher_1000: 5000, voucher_5000: 50000 },
};
const SECTION: VoucherSection = { prices: structuredClone(PRICES), bonus_bps: { voucher_200: 1000, voucher_1000: 1500, voucher_5000: 5000 } };
const RATES = { returning_bps: 500, small_bonus_bps: 1000, medium_bonus_bps: 1500, big_bonus_bps: 5000 };

Deno.test("voucher prices: a whole table passes; each broken rule answers its own sentence", () => {
  assertEquals(voucherPricesRuleBroken(PRICES), null);
  const with_ = (cur: keyof typeof PRICES, patch: Record<string, unknown>) => ({ ...PRICES, [cur]: { ...PRICES[cur], ...patch } });
  assertEquals(voucherPricesRuleBroken(with_("mxn", { voucher_200: 200000 })), "Small in MXN must cost at most Medium.");
  assertEquals(voucherPricesRuleBroken(with_("usd", { voucher_5000: 4000 })), "Medium in USD must cost at most Big.");
  assertEquals(voucherPricesRuleBroken(with_("usd", { voucher_200: 10.5 })), "Small in USD must be a whole number of cents.");
  assertEquals(voucherPricesRuleBroken(with_("usd", { voucher_200: 1 }))?.includes("Stripe's minimum charge"), true);
  assertEquals(voucherPricesRuleBroken(with_("usd", { voucher_5000: 100_000_000 }))?.includes("the most Stripe charges"), true);
  assertEquals(voucherPricesRuleBroken({ mxn: PRICES.mxn, usd: PRICES.usd }), "Every voucher needs a price in CAD.");
  assertEquals(voucherPricesRuleBroken({ ...PRICES, eur: PRICES.usd }), "EUR does not sell vouchers.");
  assertEquals(voucherPricesRuleBroken(with_("mxn", { voucher_welcome: 100 })), "voucher_welcome is not a voucher on sale.");
});

Deno.test("voucher prices: a stored table reads only its valid currencies; a broken one is dropped, never charged", () => {
  assertEquals(typedVoucherPricesFrom(PRICES), PRICES);
  const read = typedVoucherPricesFrom({ ...PRICES, usd: { voucher_200: 6000, voucher_1000: 5000, voucher_5000: 50000 } });
  assertEquals(Object.keys(read).sort(), ["cad", "mxn"]);
  assertEquals(typedVoucherPricesFrom(null), {});
});

Deno.test("voucher save: a price or bonus merged over the stored section; a broken ladder or price is refused", () => {
  const ok = mergeVoucherInput({ prices: { mxn: { voucher_200: 15000 } }, bonus_bps: { voucher_5000: 4000 } }, SECTION, RATES);
  assertEquals(ok.ok && [ok.section.prices.mxn.voucher_200, ok.section.prices.usd.voucher_200, ok.section.bonus_bps.voucher_5000], [15000, 500, 4000]);
  assertEquals(SECTION.prices.mxn.voucher_200, 10000, "the stored section is not mutated");
  const ladder = mergeVoucherInput({ bonus_bps: { voucher_1000: 900 } }, SECTION, RATES);
  assertEquals(ladder.ok ? null : ladder.field, "bonus_bps");
  const price = mergeVoucherInput({ prices: { mxn: { voucher_1000: 5000 } } }, SECTION, RATES);
  assertEquals(price.ok ? null : price.error, "Small in MXN must cost at most Medium.");
  assertEquals(mergeVoucherInput({ prices: { eur: { voucher_200: 500 } } }, SECTION, RATES).ok, false);
});

Deno.test("voucher save (money, MESITA-8092): Medium sells, so a save never moves a Medium it did not name; crossing it is refused", () => {
  // Small's price past Medium's: refused, Medium's price is a guest's price now.
  const price = mergeVoucherInput({ prices: { usd: { voucher_200: 6000 } } }, SECTION, RATES);
  assertEquals(price.ok ? null : [price.field, price.error], ["prices", "Small in USD must cost at most Medium."]);
  // Big's bonus under Medium's: refused the same way.
  const bonus = mergeVoucherInput({ bonus_bps: { voucher_5000: 1200 } }, SECTION, RATES);
  assertEquals(bonus.ok ? null : [bonus.field, bonus.error], ["bonus_bps", "Big's bonus must be at least Medium's (15%)."]);
  // A save of Small and Big inside the ladder leaves Medium exactly as stored.
  const kept = mergeVoucherInput({ prices: { usd: { voucher_200: 600 } }, bonus_bps: { voucher_5000: 4000 } }, SECTION, RATES);
  assertEquals(kept.ok && [kept.section.prices.usd.voucher_1000, kept.section.prices.mxn.voucher_1000, kept.section.bonus_bps.voucher_1000], [5000, 100000, 1500]);
  // Medium is saved by its own box.
  const medium = mergeVoucherInput({ prices: { mxn: { voucher_1000: 50000 } }, bonus_bps: { voucher_1000: 2000 } }, SECTION, RATES);
  assertEquals(medium.ok && [medium.section.prices.mxn.voucher_1000, medium.section.bonus_bps.voucher_1000], [50000, 2000]);
  assertEquals(mergeVoucherInput({ prices: { usd: { voucher_5000: 400 } } }, SECTION, RATES).ok, false);
});

Deno.test("one price (money, MESITA-6405): Premier is priced from default alone; a country entry left in an older row is never charged", () => {
  const prices = platformPricesFrom({ premier_pro_cents: { default: 10000, MX: 4900 }, premier_max_cents: { default: 100000, MX: 49900 } });
  assertEquals(premierPackCentsFor(prices), { 1: 10000, 2: 100000 });
  assertEquals(platformPricesFrom(null), PLATFORM_PRICE_SEED, "no row reads the seed");
});

Deno.test("one price (money, MESITA-6388): a save is one price per product; a country of its own is refused", () => {
  assertEquals(PLATFORM_PRICE_SEED, { place_create_cents: { default: 2000 }, premier_pro_cents: { default: 20000 }, premier_max_cents: { default: 100000 } });
  assertEquals(countryPricesRuleBroken("Premier Pro", { default: 10000 }), null);
  assertEquals(countryPricesRuleBroken("Premier Pro", { default: 10000, MX: 4900 })?.code, PRICE_KEY_NOT_DEFAULT);
  assertEquals(countryPricesRuleBroken("Premier Pro", { MX: 4900 })?.error, "Premier Pro needs a price.");
  assertEquals(countryPricesRuleBroken("Premier Pro", { default: 99.5 })?.error, "Premier Pro must be a whole number of cents.");
  assertEquals(countryPricesRuleBroken("Premier Pro", { default: 10 })?.error.startsWith("Premier Pro must be between US$"), true);
  assertEquals(countryPricesRuleBroken("Premier Pro", [10000])?.code, "invalid_prices");
  const saved = platformPricesFrom(null);
  const r = mergePlatformInput({ place_create_cents: { default: 1500 } }, saved);
  assertEquals(r.ok && [r.prices.place_create_cents, r.changed, r.prices.premier_pro_cents], [{ default: 1500 }, ["place_create_cents"], saved.premier_pro_cents]);
  const country = mergePlatformInput({ premier_pro_cents: { default: 10000, MX: 4900 } }, saved);
  assertEquals(country.ok ? null : [country.field, country.code], ["premier_pro_cents", PRICE_KEY_NOT_DEFAULT]);
});

Deno.test("save: the fee is locked, an empty save and a save with no stamp are refused, before anything is read or written", async () => {
  let touched = 0;
  const admin = new Proxy({}, { get: () => (touched++, () => { throw new Error("no database call expected"); }) }) as unknown as SupabaseClient;
  const ctx = { admin, user: { id: "u1", email: "pato@mesita" } };
  const answer = async (body: Record<string, unknown>) => {
    const res = await adminPricingSave(ctx, body);
    return [res.status, (await res.json()).code];
  };
  for (const k of ["fee_bps", "voucher_fee_bps", "voucher_fee_min_bps", "voucher_fee_max_bps"]) {
    assertEquals(await answer({ [k]: 500, vouchers: {}, expected_voucher_stamp: "v2:x" }), [400, "fee_locked"], k);
  }
  assertEquals(await answer({}), [400, "nothing_to_save"]);
  assertEquals(await answer({ vouchers: { bonus_bps: { voucher_200: 1200 } } }), [409, "config_conflict"]);
  assertEquals(await answer({ premier_pro_cents: { default: 9900 }, expected_platform_stamp: "" }), [409, "config_conflict"]);
  assertEquals(touched, 0);
});

Deno.test("Max is retired (money, MESITA-6818): a save naming premier_max_cents is refused before anything is read; Premier saves alone", async () => {
  const saved = platformPricesFrom(null);
  const r = mergePlatformInput({ premier_max_cents: { default: 200000 } }, saved);
  assertEquals(r.ok ? null : [r.field, r.code], ["premier_max_cents", "plan_retired"]);
  // Premier may now cost more than the stored Max: no Pro-under-Max order is left.
  const up = mergePlatformInput({ premier_pro_cents: { default: 150000 } }, saved);
  assertEquals(up.ok && [up.changed, up.prices.premier_max_cents], [["premier_pro_cents"], saved.premier_max_cents]);
  const admin = new Proxy({}, { get: () => () => { throw new Error("no database call expected"); } }) as unknown as SupabaseClient;
  const res = await adminPricingSave({ admin, user: { id: "u1" } }, { premier_max_cents: { default: 200000 }, expected_platform_stamp: "p:x" });
  assertEquals([res.status, (await res.json()).code], [400, "plan_retired"]);
});

function pricesAdmin(answer: { data: unknown; error: { message: string } | null }) {
  const c: Record<string, unknown> = {};
  c.select = () => c;
  c.eq = () => c;
  c.maybeSingle = () => Promise.resolve(answer);
  return { from: () => c } as unknown as SupabaseClient;
}

Deno.test("reads (money, MESITA-6375): a charge door never prices from the seed; a door that shows prices does", async () => {
  const row = { place_create_cents: { default: 2000 }, premier_pro_cents: { default: 9900 }, premier_max_cents: { default: 99900 }, updated_at: "t", updated_by: "x" };
  assertEquals((await readPlatformPricesForCharge(pricesAdmin({ data: row, error: null }))).prices.place_create_cents, { default: 2000 });
  for (const answer of [{ data: null, error: null }, { data: null, error: { message: "boom" } }]) {
    let threw = false;
    try {
      await readPlatformPricesForCharge(pricesAdmin(answer));
    } catch {
      threw = true;
    }
    assertEquals(threw, true, JSON.stringify(answer));
    assertEquals((await readPlatformPrices(pricesAdmin(answer))).prices, PLATFORM_PRICE_SEED);
  }
  // The admin save may create a missing row: strict alone does not refuse one.
  assertEquals((await readPlatformPrices(pricesAdmin({ data: null, error: null }), { strict: true })).updatedAt, null);
});

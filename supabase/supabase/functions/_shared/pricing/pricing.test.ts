// Admin › Pricing (MESITA-6354): the money rules the page saves through.
//   - Voucher prices are typed per currency, Small ≤ Medium ≤ Big, inside
//     Stripe's minimum and cap.
//   - Place and Premier prices are US$ by country, with a default for every
//     other country; a place's price is its country's, else the default.
//   - The fee is locked: a save naming it writes nothing.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { typedVoucherPricesFrom, voucherPricesRuleBroken } from "../wallet/money.ts";
import {
  COUNTRY_CODES,
  countryPricesRuleBroken,
  PLATFORM_PRICE_SEED,
  platformPricesFrom,
  premierOrderBroken,
  premierPackCentsFor,
  priceForCountry,
  readPlaceCountry,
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
const RATES = { returning_bps: 500, welcome_bonus_bps: 5000, small_bonus_bps: 1000, medium_bonus_bps: 1500, big_bonus_bps: 5000 };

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

Deno.test("country prices: the country's own price, else every other country's", () => {
  const p = { default: 1000, MX: 500, US: 2000 };
  assertEquals([priceForCountry(p, "MX"), priceForCountry(p, "mx"), priceForCountry(p, "CO"), priceForCountry(p, null), priceForCountry(p, "")], [500, 500, 1000, 1000, 1000]);
  const prices = platformPricesFrom({ premier_pro_cents: { default: 9900, MX: 4900 }, premier_max_cents: { default: 99900 } });
  assertEquals(premierPackCentsFor(prices, "MX"), { 1: 4900, 2: 99900 });
  assertEquals(premierPackCentsFor(prices, "BR"), { 1: 9900, 2: 99900 });
  assertEquals(platformPricesFrom(null), PLATFORM_PRICE_SEED, "no row reads the seed");
});

Deno.test("country prices: each broken rule answers its own sentence; a save replaces the map whole", () => {
  assertEquals(countryPricesRuleBroken("Premier Pro", { default: 9900, MX: 4900 }), null);
  assertEquals(countryPricesRuleBroken("Premier Pro", { MX: 4900 }), "Premier Pro needs a price for every other country.");
  assertEquals(countryPricesRuleBroken("Premier Pro", { default: 9900, mex: 4900 }), `Premier Pro: "mex" is not a two-letter country code.`);
  assertEquals(countryPricesRuleBroken("Premier Pro", { default: 99.5 }), "Premier Pro for every other country must be a whole number of cents.");
  assertEquals(countryPricesRuleBroken("Premier Pro", { default: 9900, MX: 10 })?.startsWith("Premier Pro for MX must be between US$"), true);
  assertEquals(countryPricesRuleBroken("Premier Pro", [9900]), "Premier Pro must be a list of prices.");
  const saved = platformPricesFrom({ place_create_cents: { default: 1000, MX: 500 } });
  const r = mergePlatformInput({ place_create_cents: { default: 1500 } }, saved);
  assertEquals(r.ok && [r.prices.place_create_cents, r.changed, r.prices.premier_pro_cents], [{ default: 1500 }, ["place_create_cents"], saved.premier_pro_cents]);
  const bad = mergePlatformInput({ premier_max_cents: { default: 1 } }, saved);
  assertEquals(bad.ok ? null : bad.field, "premier_max_cents");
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

Deno.test("country prices (MESITA-6375): only real countries, and no more entries than countries", () => {
  assertEquals(COUNTRY_CODES.size, 250, "the 249 ISO 3166-1 codes plus XK");
  for (const cc of ["MX", "US", "GB", "XK", "BR"]) assertEquals(countryPricesRuleBroken("Premier Pro", { default: 9900, [cc]: 4900 }), null, cc);
  for (const cc of ["ZZ", "UK", "EU", "AA", "QO"]) {
    assertEquals(countryPricesRuleBroken("Premier Pro", { default: 9900, [cc]: 4900 }), `Premier Pro: "${cc}" is not a country.`, cc);
  }
  const many: Record<string, number> = { default: 9900 };
  for (const a of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") for (const b of "ABCDEFGHIJ") many[a + b] = 9900;
  assertEquals(countryPricesRuleBroken("Premier Pro", many), "Premier Pro can list at most 250 countries.");
});

Deno.test("Premier order (money, MESITA-6375): Pro must cost less than Max in every country, or the upgrade quote breaks", () => {
  assertEquals(premierOrderBroken({ default: 9900 }, { default: 99900 }), null);
  assertEquals(premierOrderBroken({ default: 9900 }, { default: 9900 }), "Premier Pro must cost less than Premier Max (every other country: Pro US$99.00, Max US$99.00).");
  // A country only Max lists, priced at Pro's default: equal there.
  assertEquals(premierOrderBroken({ default: 9900 }, { default: 99900, MX: 9900 })?.includes("(MX: Pro US$99.00, Max US$99.00)"), true);
  // A country only Pro lists, above Max's default.
  assertEquals(premierOrderBroken({ default: 9900, US: 120000 }, { default: 99900 })?.includes("(US:"), true);
  assertEquals(premierOrderBroken({ default: 9900, MX: 4900 }, { default: 99900, MX: 49900 }), null);
  const saved = platformPricesFrom(null);
  const r = mergePlatformInput({ premier_max_cents: { default: 99900, MX: 9900 } }, saved);
  assertEquals(r.ok ? null : [r.field, r.error.includes("(MX:")], ["premier_max_cents", true]);
  // An unchanged stored pair never blocks saving the add-a-place price.
  const odd = platformPricesFrom({ premier_pro_cents: { default: 9900 }, premier_max_cents: { default: 9900 } });
  assertEquals(mergePlatformInput({ place_create_cents: { default: 1500 } }, odd).ok, true);
});

function pricesAdmin(answer: { data: unknown; error: { message: string } | null }, rpc: { data: unknown; error: { message: string } | null } = { data: "mx", error: null }) {
  const c: Record<string, unknown> = {};
  c.select = () => c;
  c.eq = () => c;
  c.maybeSingle = () => Promise.resolve(answer);
  return { from: () => c, rpc: () => Promise.resolve(rpc) } as unknown as SupabaseClient;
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
  // The place's country: upper case; a failed lookup throws only when strict.
  assertEquals(await readPlaceCountry(pricesAdmin({ data: null, error: null }), "p"), "MX");
  const failed = pricesAdmin({ data: null, error: null }, { data: null, error: { message: "boom" } });
  assertEquals(await readPlaceCountry(failed, "p"), null);
  let threw = false;
  try {
    await readPlaceCountry(failed, "p", { strict: true });
  } catch {
    threw = true;
  }
  assertEquals(threw, true);
});

Deno.test("country list (MESITA-6375): Admin › Pricing's twin lists the same countries", async () => {
  const src = await Deno.readTextFile(new URL("../../../../../apps/web-admin/src/app/(app)/pricing/pricing-rules.ts", import.meta.url));
  const block = src.slice(src.indexOf("export const COUNTRY_CODES"), src.indexOf(".split(\" \")"));
  const codes = [...block.matchAll(/\b[A-Z]{2}\b/g)].map((m) => m[0]);
  assertEquals(codes, [...COUNTRY_CODES]);
});

// MESITA-3302 — money arithmetic: integer centavos, basis points, rounded
// down. Money, so pinned.

import { assertEquals } from "jsr:@std/assert@1";
import { bps, MESITA_FEE_BPS_BID, MESITA_FEE_BPS_BILL, MESITA_FEE_BPS_VOUCHER, OFFER_PACKAGE, VOUCHER_CATALOG, VOUCHER_SIZES, voucherBonusCents, vouchersUpToPct, voucherPriceCents, voucherPricesFrom, voucherPriceConfigFrom, VOUCHER_PRICE_MAX_CENTS, VOUCHER_BASE_MAX_CENTS, VOUCHER_PRICE_MULT_MAX, VOUCHER_PRICE_CENTS, VOUCHER_CURRENCY_LIST, toStripeAmount, fromStripeAmount, currencyForCountry, countryForCurrency } from "./money.ts";

Deno.test("bps rounds down to the cent", () => {
  assertEquals(bps(999_99, 500), 4999);
  assertEquals(bps(5_000_00, 3000), 150000);
  assertEquals(bps(1, 500), 0);
  assertEquals(bps(0, 500), 0);
});

Deno.test("Mesita's fee: 5% on vouchers, card bills and bids, one rate (MESITA-6725, MESITA-7647)", () => {
  assertEquals(MESITA_FEE_BPS_VOUCHER, 500);
  assertEquals(MESITA_FEE_BPS_BILL, 500);
  assertEquals(MESITA_FEE_BPS_BID, 500);
});

Deno.test("the catalog's prices, bonuses and fees, in centavos (MESITA-5134: one package)", () => {
  // MESITA-8092: Small MX$200 +5%, Medium MX$500 +10% and Big MX$2,000 +20% sell.
  assertEquals(voucherPriceCents("voucher_200"), 200_00);
  assertEquals(voucherBonusCents("voucher_200"), 10_00);
  assertEquals(voucherPriceCents("voucher_1000"), 500_00);
  assertEquals(voucherBonusCents("voucher_1000"), 50_00);
  assertEquals(voucherPriceCents("voucher_5000"), 2_000_00);
  assertEquals(voucherBonusCents("voucher_5000"), 400_00);
  // The package row's numbers win over the fallback.
  assertEquals(voucherBonusCents("voucher_5000", "mxn", { voucher_5000: 3000 }), 600_00);
  assertEquals(voucherBonusCents("voucher_200", "mxn", { voucher_5000: 3000 }), 10_00);
  // US and Canadian dollars: base 10 (MX$20 ≈ US$1): $10, $25, $100.
  for (const cur of ["usd", "cad"]) {
    assertEquals(voucherPriceCents("voucher_200", cur), 10_00);
    assertEquals(voucherPriceCents("voucher_1000", cur), 25_00);
    assertEquals(voucherPriceCents("voucher_5000", cur), 100_00);
  }
  assertEquals(voucherBonusCents("voucher_200", "usd"), 50);
  assertEquals(voucherPriceCents("voucher_200", "eur"), null);
  assertEquals(voucherPriceCents("voucher_200", "jpy"), null);
  assertEquals(Object.keys(VOUCHER_PRICE_CENTS).sort(), ["cad", "mxn", "usd"]);
  // One table: Small and Big are the base times the size's multiplier.
  // Medium's multiplier (5) prices nothing: it is the twin of the row's
  // medium_price_mult, kept for the ladder CHECK. Medium's price is typed
  // per currency, in explicit cents (MESITA-8092: MX$500 is 2.5 times Small).
  assertEquals(VOUCHER_SIZES, {
    voucher_200: { size: "small", multiplier: 1 },
    voucher_1000: { size: "medium", multiplier: 5 },
    voucher_5000: { size: "big", multiplier: 10 },
  });
  for (const cur of Object.keys(VOUCHER_PRICE_CENTS)) {
    const row = VOUCHER_CURRENCY_LIST.find((r) => r.code === cur.toUpperCase())!;
    assertEquals(voucherPriceCents("voucher_200", cur), row.small * 100 * VOUCHER_SIZES.voucher_200.multiplier, `${cur} small`);
    assertEquals(voucherPriceCents("voucher_5000", cur), row.small * 100 * VOUCHER_SIZES.voucher_5000.multiplier, `${cur} big`);
    assertEquals(voucherPriceCents("voucher_1000", cur), row.medium * 100, `${cur} medium`);
  }
  assertEquals(VOUCHER_CURRENCY_LIST.map((r) => [r.code, r.small, r.medium]), [["MXN", 200, 500], ["USD", 10, 25], ["CAD", 10, 25]]);
  assertEquals(VOUCHER_PRICE_CENTS, {
    mxn: { voucher_200: 200_00, voucher_1000: 500_00, voucher_5000: 2_000_00 },
    usd: { voucher_200: 10_00, voucher_1000: 25_00, voucher_5000: 100_00 },
    cad: { voucher_200: 10_00, voucher_1000: 25_00, voucher_5000: 100_00 },
  });
  // The catalog's own lines (pesos) agree with the price table.
  for (const [k, v] of Object.entries(VOUCHER_CATALOG)) assertEquals(v.price_cents, voucherPriceCents(k as keyof typeof VOUCHER_CATALOG), k);
});

Deno.test("the fallback catalog is the package's seed: 5% cashback, 5 · 10 · 20 (MESITA-5134, MESITA-8092)", () => {
  assertEquals(OFFER_PACKAGE, { returning_bps: 500, small_bonus_bps: 500, medium_bonus_bps: 1000, big_bonus_bps: 2000 });
  assertEquals(
    [VOUCHER_CATALOG.voucher_200.bonus_bps, VOUCHER_CATALOG.voucher_1000.bonus_bps, VOUCHER_CATALOG.voucher_5000.bonus_bps],
    [500, 1000, 2000],
  );
  // Prepay never pays less than Pay (cashback is off in the MVP, MESITA-5145,
  // and no longer has to sit below Small, MESITA-6354); one Big beats ten
  // Smalls (10 × MX$10 < MX$400).
  assertEquals(OFFER_PACKAGE.returning_bps <= OFFER_PACKAGE.small_bonus_bps, true);
  assertEquals(voucherBonusCents("voucher_5000") > 10 * voucherBonusCents("voucher_200"), true);
  // No fixed voucher pays more than the smaller bid (+30%, bid_config.small_bonus_bps).
  assertEquals(Math.max(OFFER_PACKAGE.small_bonus_bps, OFFER_PACKAGE.medium_bonus_bps, OFFER_PACKAGE.big_bonus_bps) <= 3000, true);
});

Deno.test("every Stripe zero-decimal currency converts at the boundary; ISK and UGX stay as Stripe writes them (MESITA-5889)", () => {
  for (const cur of ["krw", "VND", "xof", "pyg"]) {
    assertEquals(toStripeAmount(25_000_00, cur), 25_000, cur);
    assertEquals(fromStripeAmount(25_000, cur), 25_000_00, cur);
  }
  for (const cur of ["isk", "ugx", "mxn", "eur", null, undefined, "constructor"]) {
    assertEquals(toStripeAmount(25_000_00, cur), 25_000_00, String(cur));
    assertEquals(fromStripeAmount(25_000, cur), 25_000, String(cur));
  }
});

Deno.test("Stripe gets yen and Chilean pesos in whole units; the ledger keeps hundredths (MESITA-3923)", () => {
  assertEquals(toStripeAmount(1_000_00, "jpy"), 1000);
  assertEquals(toStripeAmount(1_000_00, "JPY"), 1000);
  assertEquals(toStripeAmount(1_100_00, "clp"), 1100);
  assertEquals(toStripeAmount(10_00, "usd"), 1000);
  assertEquals(fromStripeAmount(1000, "jpy"), 1_000_00);
  assertEquals(fromStripeAmount(1000, "usd"), 1000);
  assertEquals(currencyForCountry("ES"), "eur");
  assertEquals(currencyForCountry("jp"), "jpy");
  assertEquals(currencyForCountry("AR"), null);
  assertEquals(countryForCurrency("eur", "FR"), "FR");
  assertEquals(countryForCurrency("eur", "MX"), "ES");
  assertEquals(countryForCurrency("cad"), "CA");
  // MESITA-5145: every voucher's paid part is spendable at once; its bonus
  // lands in 3 hours.
  for (const line of Object.values(VOUCHER_CATALOG)) {
    assertEquals(line.available_after_sec, 0);
    assertEquals(line.bonus_after_sec, 10800);
  }
  // No Story voucher since MESITA-4642: its key left the catalog.
  assertEquals("voucher_story" in VOUCHER_CATALOG, false);
});

Deno.test("the list pill's line is the best bonus among what the place sells (MESITA-3312, MESITA-5134)", () => {
  assertEquals(vouchersUpToPct([]), null);
  assertEquals(vouchersUpToPct(["voucher_200"]), 5);
  assertEquals(vouchersUpToPct(["voucher_200", "voucher_1000"]), 10);
  assertEquals(vouchersUpToPct(["voucher_200", "voucher_5000"]), 20);
  assertEquals(vouchersUpToPct(["voucher_200", "voucher_5000"], { voucher_5000: 3000 }), 30);
});

// ── MESITA-5551: the prices are configuration ─────────────────────────────

// The migration that last set the base and the multipliers (MESITA-6667);
// 20261206100000 created the columns.
const PRICE_MIGRATION = new URL("../../../migrations/20270131020000_two_vouchers_small_and_big.sql", import.meta.url);
// The migration that last set the typed prices (MESITA-8092: Medium at MX$500).
const TYPED_MIGRATION = new URL("../../../migrations/20270212000200_three_vouchers.sql", import.meta.url);

Deno.test("no stored price reads exactly today's prices: a missing row, an empty row and the seeded row all equal the code's table (MESITA-5551)", () => {
  assertEquals(voucherPricesFrom(null), VOUCHER_PRICE_CENTS);
  assertEquals(voucherPricesFrom({}), VOUCHER_PRICE_CENTS);
  const seeded = { voucher_base_cents: { mxn: 20000, usd: 1000, cad: 1000 }, small_price_mult: 1, medium_price_mult: 5, big_price_mult: 10 };
  assertEquals(voucherPricesFrom(seeded), VOUCHER_PRICE_CENTS);
  assertEquals(VOUCHER_PRICE_CENTS.mxn, { voucher_200: 200_00, voucher_1000: 500_00, voucher_5000: 2_000_00 });
  // The live row as the migration leaves it: the typed prices are the prices.
  const live = { ...seeded, voucher_prices_cents: { mxn: { voucher_200: 20000, voucher_1000: 50000, voucher_5000: 200000 }, usd: { voucher_200: 1000, voucher_1000: 2500, voucher_5000: 10000 }, cad: { voucher_200: 1000, voucher_1000: 2500, voucher_5000: 10000 } } };
  assertEquals(voucherPricesFrom(live), VOUCHER_PRICE_CENTS);
});

Deno.test("the migration seeds the code's own base and multipliers (MESITA-5551)", async () => {
  const sql = await Deno.readTextFile(PRICE_MIGRATION);
  const base = /alter column voucher_base_cents set default '([^']+)'::jsonb/.exec(sql)?.[1];
  assertEquals(JSON.parse(base ?? "null"), Object.fromEntries(VOUCHER_CURRENCY_LIST.map((r) => [r.code.toLowerCase(), r.small * 100])));
  const mult = Object.fromEntries([...sql.matchAll(/alter column (\w+)_price_mult set default (\d+)/g)].map((m) => [m[1], Number(m[2])]));
  // Welcome is gone (MESITA-7490); the migration that set it is history.
  delete mult.welcome;
  assertEquals(mult, Object.fromEntries(Object.values(VOUCHER_SIZES).map((v) => [v.size, v.multiplier])));
  // The row is set to the same values as the defaults.
  const set = /update public\.cashback_defaults\s+set ([\s\S]*?)\s+where id;/.exec(sql)?.[1] ?? "";
  assertEquals(set.includes(`voucher_base_cents = '${base}'::jsonb`), true);
  assertEquals(/medium_price_mult = 5,\s+big_price_mult = 10,/.test(set), true);
});

Deno.test("the three-voucher migration stores the code's own prices and Big's bonus, on the row and as the column defaults (MESITA-8092)", async () => {
  const sql = await Deno.readTextFile(TYPED_MIGRATION);
  // The typed prices it stores (they win over base × multiplier) are the code's own.
  const typed = JSON.parse(/alter column voucher_prices_cents set default '([^']+)'::jsonb/.exec(sql)?.[1] ?? "null");
  assertEquals(typed, VOUCHER_PRICE_CENTS);
  assertEquals(typed.mxn.voucher_1000, 500_00);
  const set = /update public\.cashback_defaults\s+set ([\s\S]*?)\s+where id;/.exec(sql)?.[1] ?? "";
  assertEquals(set.includes(`voucher_prices_cents = '${JSON.stringify(typed).replaceAll('":', '": ').replaceAll(',"', ', "')}'::jsonb`), true, "the row gets the same table as the default");
  assertEquals(/big_bonus_bps = (\d+),/.exec(set)?.[1], String(OFFER_PACKAGE.big_bonus_bps));
  assertEquals(/alter column big_bonus_bps set default (\d+)/.exec(sql)?.[1], String(OFFER_PACKAGE.big_bonus_bps));
  // The dead multiplier is not moved: it stays the ladder number the code twins.
  assertEquals(/medium_price_mult\s*=/.test(set), false);
});

Deno.test("with no typed prices, a stored base and a stored multiplier price Small and Big in that currency; Medium is the code's own, never its multiplier (MESITA-5551, MESITA-8092)", () => {
  const t = voucherPricesFrom({ voucher_base_cents: { mxn: 15000, usd: 500, cad: 500 }, small_price_mult: 2, medium_price_mult: 10, big_price_mult: 50 });
  assertEquals(t.mxn, { voucher_200: 300_00, voucher_1000: 500_00, voucher_5000: 7_500_00 });
  assertEquals(t.usd, { voucher_200: 10_00, voucher_1000: 25_00, voucher_5000: 250_00 });
  // Medium is held inside the ladder: never under Small, never over Big.
  assertEquals(voucherPricesFrom({ voucher_base_cents: { mxn: 60000, usd: 1000, cad: 1000 } }).mxn, { voucher_200: 600_00, voucher_1000: 600_00, voucher_5000: 6_000_00 });
  assertEquals(voucherPricesFrom({ voucher_base_cents: { mxn: 20000, usd: 1000, cad: 1000 }, big_price_mult: 2 }).mxn, { voucher_200: 200_00, voucher_1000: 400_00, voucher_5000: 400_00 });
  assertEquals(voucherPriceCents("voucher_200", "mxn", t), 300_00);
  assertEquals(voucherPriceCents("voucher_200", "MXN", t), 300_00);
  // The bonus is on the stored price (the fee too: fee.test.ts).
  assertEquals(voucherBonusCents("voucher_200", "mxn", { voucher_200: 1000, prices: t }), 30_00);
  // No table: the code's.
  assertEquals(voucherPriceCents("voucher_200", "mxn", null), 200_00);
  assertEquals(voucherBonusCents("voucher_200", "mxn", { voucher_200: 1000 }), 20_00);
});

Deno.test("a number the row should never hold reads the code's, one number at a time; a currency the code does not sell never sells (MESITA-5551)", () => {
  const t = voucherPricesFrom({
    voucher_base_cents: { mxn: "15000", usd: 0, cad: 600.5, eur: 500 },
    small_price_mult: 1.5,
    medium_price_mult: 20,
    big_price_mult: 100000,
  });
  // Bad base, Small and Big multipliers read the code's (200, ×1, ×10); Medium's ×20 prices nothing.
  assertEquals(t.mxn, { voucher_200: 200_00, voucher_1000: 500_00, voucher_5000: 2_000_00 });
  assertEquals(t.usd.voucher_200, 10_00);
  assertEquals(t.cad.voucher_200, 10_00);
  assertEquals("eur" in t, false);
  assertEquals(voucherPriceCents("voucher_200", "eur", { eur: { voucher_200: 1, voucher_1000: 1, voucher_5000: 1 } }), null);
  for (const bad of [[], "x", 7, null]) assertEquals(voucherPricesFrom({ voucher_base_cents: bad }), VOUCHER_PRICE_CENTS);
  // A table missing a number answers the seed for it.
  assertEquals(voucherPriceCents("voucher_1000", "mxn", { mxn: { voucher_200: 300_00 } as never }), 500_00);
});

// ── MESITA-5586: no price passes Stripe's charge limit ────────────────────

const CAP_MIGRATION = new URL("../../../migrations/20261208120000_voucher_price_cap.sql", import.meta.url);
const SEED_CONFIG = { voucher_base_cents: { mxn: 20000, usd: 1000, cad: 1000 }, small_price_mult: 1, medium_price_mult: 5, big_price_mult: 10 };

Deno.test("the stored configuration reads back as stored; no row is the code's base and multipliers (MESITA-5586)", () => {
  assertEquals(voucherPriceConfigFrom(null), SEED_CONFIG);
  assertEquals(voucherPriceConfigFrom({}), SEED_CONFIG);
  const stored = { voucher_base_cents: { mxn: 15000, usd: 700, cad: 600 }, small_price_mult: 3, medium_price_mult: 20, big_price_mult: 50 };
  assertEquals(voucherPriceConfigFrom(stored), stored);
  // A currency the code does not sell is never answered.
  assertEquals(voucherPriceConfigFrom({ voucher_base_cents: { mxn: 15000, eur: 500 } }).voucher_base_cents, { mxn: 15000, usd: 1000, cad: 1000 });
});

Deno.test("the cap is Stripe's 99,999,999 and the migration's CHECK holds the same number (MESITA-5586)", async () => {
  assertEquals(VOUCHER_PRICE_MAX_CENTS, 99_999_999);
  // The two ranges alone would pass it: that is why the cap exists.
  assertEquals(VOUCHER_BASE_MAX_CENTS * VOUCHER_PRICE_MULT_MAX > VOUCHER_PRICE_MAX_CENTS, true);
  const sql = await Deno.readTextFile(CAP_MIGRATION);
  assertEquals(/<= (\d+)\s+end\s+\);/.exec(sql)?.[1], String(VOUCHER_PRICE_MAX_CENTS));
  // The CHECK takes the largest base of exactly the selling currencies.
  for (const r of VOUCHER_CURRENCY_LIST) assertEquals(sql.includes(`(voucher_base_cents ->> '${r.code.toLowerCase()}')::numeric`), true, r.code);
});

Deno.test("the reader: a stored price above the limit is never the price; that voucher reads the code's, the rest stay stored (MESITA-5586)", () => {
  // The CHECK refuses this row; the reader still never answers a charge Stripe refuses.
  const t = voucherPricesFrom({ voucher_base_cents: { mxn: 1_000_000, usd: 500, cad: 500 }, small_price_mult: 1, medium_price_mult: 10, big_price_mult: 100 });
  // Small above the Big the code answered: Medium is the code's own, and the row's CHECK is what refuses the ladder.
  assertEquals(t.mxn, { voucher_200: 1_000_000, voucher_1000: VOUCHER_PRICE_CENTS.mxn.voucher_1000, voucher_5000: VOUCHER_PRICE_CENTS.mxn.voucher_5000 });
  assertEquals(t.usd, { voucher_200: 5_00, voucher_1000: 25_00, voucher_5000: 500_00 });
  for (const cur of Object.keys(t)) for (const price of Object.values(t[cur])) assertEquals(price <= VOUCHER_PRICE_MAX_CENTS, true);
  // The limit itself is a price.
  assertEquals(voucherPricesFrom({ ...SEED_CONFIG, voucher_base_cents: { mxn: 729_927, usd: 500, cad: 500 }, big_price_mult: 137 }).mxn.voucher_5000, VOUCHER_PRICE_MAX_CENTS);
});

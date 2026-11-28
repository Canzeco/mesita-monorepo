// MESITA-3302 — money arithmetic: integer centavos, basis points, rounded
// down. Money, so pinned.

import { assertEquals } from "jsr:@std/assert@1";
import { bps, MESITA_FEE_BPS_PAYMENT, MESITA_FEE_BPS_VOUCHER, OFFER_PACKAGE, VOUCHER_CATALOG, VOUCHER_SIZES, voucherBonusCents, voucherFeeCents, vouchersUpToPct, voucherPriceCents, VOUCHER_PRICE_CENTS, VOUCHER_CURRENCY_LIST, toStripeAmount, fromStripeAmount, currencyForCountry, countryForCurrency } from "./money.ts";

Deno.test("bps rounds down to the cent", () => {
  assertEquals(bps(999_99, 500), 4999);
  assertEquals(bps(5_000_00, 3000), 150000);
  assertEquals(bps(1, 500), 0);
  assertEquals(bps(0, 500), 0);
});

Deno.test("the fee rates are 5% each", () => {
  assertEquals(MESITA_FEE_BPS_VOUCHER, 500);
  assertEquals(MESITA_FEE_BPS_PAYMENT, 500);
});

Deno.test("the catalog's prices, bonuses and fees, in centavos (MESITA-5134: one package)", () => {
  // Welcome and Small MX$100, Medium MX$1,000, Big MX$10,000 (×1, ×1, ×10, ×100);
  // bonuses Welcome 50 · Small 10 · Medium 15 · Big 50, the seed's.
  assertEquals(voucherPriceCents("voucher_welcome"), 100_00);
  assertEquals(voucherPriceCents("voucher_200"), 100_00);
  assertEquals(voucherBonusCents("voucher_200"), 10_00);
  assertEquals(voucherPriceCents("voucher_1000"), 1_000_00);
  assertEquals(voucherBonusCents("voucher_1000"), 150_00);
  assertEquals(voucherPriceCents("voucher_5000"), 10_000_00);
  assertEquals(voucherBonusCents("voucher_5000"), 5_000_00);
  assertEquals(voucherBonusCents("voucher_welcome"), 50_00);
  // The package row's numbers win over the fallback.
  assertEquals(voucherBonusCents("voucher_5000", "mxn", { voucher_5000: 3000 }), 3_000_00);
  assertEquals(voucherBonusCents("voucher_200", "mxn", { voucher_5000: 3000 }), 10_00);
  // US and Canadian dollars: base 5 (MX$20 ≈ US$1): $5, $5, $50, $500.
  for (const cur of ["usd", "cad"]) {
    assertEquals(voucherPriceCents("voucher_welcome", cur), 5_00);
    assertEquals(voucherPriceCents("voucher_200", cur), 5_00);
    assertEquals(voucherPriceCents("voucher_1000", cur), 50_00);
    assertEquals(voucherPriceCents("voucher_5000", cur), 500_00);
    assertEquals(voucherPriceCents("voucher_vip", cur), 5_00);
  }
  assertEquals(voucherBonusCents("voucher_200", "usd"), 50);
  assertEquals(voucherPriceCents("voucher_200", "eur"), null);
  assertEquals(voucherPriceCents("voucher_200", "jpy"), null);
  assertEquals(Object.keys(VOUCHER_PRICE_CENTS).sort(), ["cad", "mxn", "usd"]);
  // One table: every price is the base times the size's multiplier.
  assertEquals(VOUCHER_SIZES, {
    voucher_welcome: { size: "welcome", multiplier: 1 },
    voucher_200: { size: "small", multiplier: 1 },
    voucher_1000: { size: "medium", multiplier: 10 },
    voucher_5000: { size: "big", multiplier: 100 },
    voucher_vip: { size: "vip", multiplier: 1 },
  });
  for (const cur of Object.keys(VOUCHER_PRICE_CENTS)) {
    const row = VOUCHER_CURRENCY_LIST.find((r) => r.code === cur.toUpperCase())!;
    for (const [k, v] of Object.entries(VOUCHER_SIZES)) {
      assertEquals(voucherPriceCents(k as keyof typeof VOUCHER_SIZES, cur), row.small * 100 * v.multiplier, `${cur} ${k}`);
    }
  }
  assertEquals(VOUCHER_CURRENCY_LIST.map((r) => [r.code, r.small]), [["MXN", 100], ["USD", 5], ["CAD", 5]]);
  // The catalog's own lines (pesos) agree with the price table.
  for (const [k, v] of Object.entries(VOUCHER_CATALOG)) assertEquals(v.price_cents, voucherPriceCents(k as keyof typeof VOUCHER_CATALOG), k);
});

Deno.test("the fallback catalog is the package's seed: 5% cashback, 50 · 10 · 15 · 50 (MESITA-5134)", () => {
  assertEquals(OFFER_PACKAGE, { returning_bps: 500, welcome_bonus_bps: 5000, small_bonus_bps: 1000, medium_bonus_bps: 1500, big_bonus_bps: 5000 });
  assertEquals(
    [VOUCHER_CATALOG.voucher_welcome.bonus_bps, VOUCHER_CATALOG.voucher_200.bonus_bps, VOUCHER_CATALOG.voucher_1000.bonus_bps, VOUCHER_CATALOG.voucher_5000.bonus_bps],
    [5000, 1000, 1500, 5000],
  );
  // Prepay beats Pay; one bigger voucher beats ten smaller ones.
  assertEquals(OFFER_PACKAGE.returning_bps < OFFER_PACKAGE.small_bonus_bps, true);
  assertEquals(voucherBonusCents("voucher_1000") > 10 * voucherBonusCents("voucher_200"), true);
  assertEquals(voucherBonusCents("voucher_5000") > 10 * voucherBonusCents("voucher_1000"), true);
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
  // VIP (off sale) MX$100 +100%; every voucher's credit lands in 3 hours.
  assertEquals(voucherBonusCents("voucher_vip"), 100_00);
  assertEquals(VOUCHER_CATALOG.voucher_vip.available_after_sec, 10800);
  assertEquals(VOUCHER_CATALOG.voucher_welcome.available_after_sec, 10800);
  assertEquals(voucherFeeCents("voucher_200"), 5_00);
  assertEquals(voucherFeeCents("voucher_5000"), 500_00);
  assertEquals(VOUCHER_CATALOG.voucher_200.available_after_sec, 10800);
  // No Story voucher since MESITA-4642: its key left the catalog.
  assertEquals("voucher_story" in VOUCHER_CATALOG, false);
});

Deno.test("the list pill's line is the best bonus among what the place sells, Welcome left out (MESITA-3312, MESITA-5134)", () => {
  assertEquals(vouchersUpToPct([]), null);
  assertEquals(vouchersUpToPct(["voucher_200"]), 10);
  assertEquals(vouchersUpToPct(["voucher_200", "voucher_1000"]), 15);
  assertEquals(vouchersUpToPct(["voucher_200", "voucher_5000"]), 50);
  assertEquals(vouchersUpToPct(["voucher_200", "voucher_5000"], { voucher_5000: 3000 }), 30);
  // Welcome is once per guest: the line says what every guest gets.
  assertEquals(vouchersUpToPct(["voucher_welcome", "voucher_200", "voucher_1000"]), 15);
  assertEquals(vouchersUpToPct(["voucher_welcome"]), null);
  assertEquals(vouchersUpToPct(["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"]), 50);
});

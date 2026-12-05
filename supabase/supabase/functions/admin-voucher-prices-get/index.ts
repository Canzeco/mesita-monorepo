// admin-voucher-prices-get — the voucher catalog, read-only, for Admin ›
// Payments › Vouchers (MESITA-3918). One row per voucher: its bonus, its
// wait, whether it is on sale, and its price in every currency that sells
// vouchers (MESITA-3917).
// MESITA-5551 (Pato, 2026-12-04, reversing MESITA-3918's "must not be
// directly configurable"): THE PRICES ARE CONFIGURATION, the package row's
// base per currency and multiplier per voucher (readVoucherPrices);
// VOUCHER_PRICE_CENTS is only their seed and fallback. This door still only
// reads; `prices_stored` is false when the read failed and the answer shows
// the code's prices.
// MESITA-5586: Admin › Offers edits them (admin-cashback-defaults-save), so
// the answer carries what is stored, not only what it computes to:
// `price_config` is the stored base per currency (centavos, lower-case code)
// and the four stored multipliers, in the save's own body shape, null when
// the read failed (the card stays read-only); `price_limits` are the save's
// ranges and Stripe's cap, so the screen names a broken rule from the
// server's numbers. Each voucher's `multiplier` is its stored one.
// MESITA-5134: the bonuses are THE PACKAGE, the cashback_defaults row that
// Admin › Offers edits for every place (admin-cashback-defaults-save);
// each voucher also names its size and its price multiplier
// (VOUCHER_SIZES: Welcome and Small ×1, Medium ×10, Big ×100 the base).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import {
  UNSUPPORTED_COUNTRIES,
  VOUCHER_BASE_MAX_CENTS,
  VOUCHER_BASE_MIN_CENTS,
  VOUCHER_CATALOG,
  VOUCHER_CURRENCY_LIST,
  VOUCHER_PRICE_MAX_CENTS,
  VOUCHER_PRICE_MULT_FIELDS,
  VOUCHER_PRICE_MULT_MAX,
  VOUCHER_SIZES,
  voucherBonusBps,
  voucherBonusCents,
  voucherPriceConfigFrom,
  voucherPricesFrom,
} from "../_shared/wallet/money.ts";
import { MONEY_VOUCHER_KEYS, NOT_YET_SELLABLE } from "../_shared/wallet/money-state.ts";
import { readCashbackDefaults, readPreviewOrder, readVoucherPriceConfig, voucherBonusFrom } from "../_shared/wallet/cashback.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { readFeeTerms } from "../_shared/business/credit-lines.ts";

serveJson("admin-voucher-prices-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  // MESITA-4700: the package Admin › Offers edits; null when the read fails
  // (the card says so rather than show a wrong rate; the catalog falls back).
  const cashback_defaults = await readCashbackDefaults(ctx.admin).catch((err) => {
    console.error("[admin-voucher-prices-get] cashback_defaults", errorMessage(err));
    return null;
  });
  // MESITA-5551: the stored prices; the code's when the read fails.
  // MESITA-5586: the stored base and multipliers themselves; the table is
  // computed from them, so the two can never disagree.
  const price_config = await readVoucherPriceConfig(ctx.admin).catch((err) => {
    console.error("[admin-voucher-prices-get] voucher_prices", errorMessage(err));
    return null;
  });
  const config = price_config ?? voucherPriceConfigFrom(null);
  const table = voucherPricesFrom(config);
  const bonus = voucherBonusFrom(cashback_defaults, table);
  // MESITA-5158: the Prepay preview's order (Admin › Offers edits it).
  const preview_order = await readPreviewOrder(ctx.admin);
  const currencies = Object.keys(table).map((c) => c.toUpperCase());
  const vouchers = MONEY_VOUCHER_KEYS.map((key) => ({
    key,
    size: VOUCHER_SIZES[key].size,
    // The stored multiplier (MESITA-5586), never one derived from a price.
    multiplier: config[VOUCHER_PRICE_MULT_FIELDS[key]],
    kind: VOUCHER_CATALOG[key].kind,
    bonus_bps: voucherBonusBps(key, bonus),
    available_after_sec: VOUCHER_CATALOG[key].available_after_sec,
    // MESITA-5145: the bonus's own wait (what was paid is spendable at once).
    bonus_after_sec: VOUCHER_CATALOG[key].bonus_after_sec,
    on_sale: !NOT_YET_SELLABLE[key],
    prices: Object.fromEntries(
      Object.entries(table).map(([cur, row]) => [
        cur.toUpperCase(),
        { price_cents: row[key], credit_cents: row[key] + voucherBonusCents(key, cur, bonus) },
      ]),
    ),
  }));
  // MESITA-3919: the currencies, and which of them sell today. `small` is
  // Small's price in whole units, `big` Big's (the stored ones, MESITA-5551).
  const currency_list = VOUCHER_CURRENCY_LIST.map((r) => {
    const row = table[r.code.toLowerCase()];
    return {
      code: r.code,
      country: r.country,
      small: row ? row.voucher_200 / 100 : r.small,
      big: row ? row.voucher_5000 / 100 : r.small * VOUCHER_SIZES.voucher_5000.multiplier,
      selling: !!row,
    };
  });
  // MESITA-5409: Mesita's fee today and its range (Admin › Offers edits them).
  const fee = await readFeeTerms(ctx.admin);
  return json({
    ok: true,
    currencies,
    fee_bps: fee.fee_bps,
    fee_range: fee,
    vouchers,
    currency_list,
    unsupported: UNSUPPORTED_COUNTRIES,
    cashback_defaults,
    preview_order,
    prices_stored: price_config !== null,
    price_config,
    price_limits: {
      base_min_cents: VOUCHER_BASE_MIN_CENTS,
      base_max_cents: VOUCHER_BASE_MAX_CENTS,
      mult_max: VOUCHER_PRICE_MULT_MAX,
      price_max_cents: VOUCHER_PRICE_MAX_CENTS,
    },
  });
});

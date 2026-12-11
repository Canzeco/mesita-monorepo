// The voucher catalog as Admin › Offers reads it, served by
// admin-voucher-prices-get (moved out of its index.ts, MESITA-5586). It only
// reads: the package's one writer is cashback-save.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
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
} from "./money.ts";
import { MONEY_VOUCHER_KEYS, NOT_YET_SELLABLE } from "./money-state.ts";
import { feeStamp, packageStamp, readCashbackDefaults, readPreviewOrder, readVoucherPriceConfig, readVoucherPrices, voucherBaseFloorCents, voucherBonusFrom, voucherPriceStamp } from "./cashback.ts";
import { errorMessage } from "../core/errors.ts";
import { readFeeTerms } from "../business/credit-lines.ts";

/** The save's ranges and Stripe's cap (MESITA-5586), so the screen names a
 *  broken price rule from the server's numbers, never a copy of them.
 *  `base_floor_cents` (MESITA-5634) is Stripe's minimum charge per selling
 *  currency: a base below it is refused. */
export const VOUCHER_PRICE_LIMITS = {
  base_min_cents: VOUCHER_BASE_MIN_CENTS,
  base_max_cents: VOUCHER_BASE_MAX_CENTS,
  mult_max: VOUCHER_PRICE_MULT_MAX,
  price_max_cents: VOUCHER_PRICE_MAX_CENTS,
  base_floor_cents: voucherBaseFloorCents(),
} as const;

/** admin-voucher-prices-get's answer, without `ok`. */
export async function adminVoucherPrices(admin: SupabaseClient) {
  // MESITA-4700: the package Admin › Offers edits; null when the read fails
  // (the card says so rather than show a wrong rate; the catalog falls back).
  const cashback_defaults = await readCashbackDefaults(admin).catch((err) => {
    console.error("[admin-voucher-prices-get] cashback_defaults", errorMessage(err));
    return null;
  });
  // MESITA-5586: the stored base and multipliers themselves (null when the
  // read fails: the answer shows the code's prices and the card stays
  // read-only). The price table is computed from them, so what is shown and
  // what is stored can never disagree.
  const price_config = await readVoucherPriceConfig(admin).catch((err) => {
    console.error("[admin-voucher-prices-get] voucher_prices", errorMessage(err));
    return null;
  });
  const config = price_config ?? voucherPriceConfigFrom(null);
  // MESITA-6354: the live table, the typed prices of Admin › Pricing.
  const table = await readVoucherPrices(admin).catch((err) => {
    console.error("[admin-voucher-prices-get] voucher_prices_table", errorMessage(err));
    return voucherPricesFrom(null);
  });
  const bonus = voucherBonusFrom(cashback_defaults, table);
  // MESITA-5158: the Prepay preview's order (Admin › Offers edits it).
  const preview_order = await readPreviewOrder(admin);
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
  const fee = await readFeeTerms(admin);
  return {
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
    // MESITA-5634: the stored prices' stamp, which a price save sends back as
    // `expected_price_stamp`; null when the read failed (no save is possible).
    price_stamp: price_config ? voucherPriceStamp(price_config) : null,
    price_limits: VOUCHER_PRICE_LIMITS,
    // MESITA-6016: the bonuses' and the fee's stamps, which a save of either
    // sends back as `expected_package_stamp` / `expected_fee_stamp`. The
    // package's is null when its read failed (no save is possible). The fee's
    // is that of the numbers shown, the code's fallback included: the save judges
    // it against the stored fee, so a fallback never saves over another range.
    package_stamp: cashback_defaults ? packageStamp(cashback_defaults) : null,
    fee_stamp: feeStamp(fee),
  };
}

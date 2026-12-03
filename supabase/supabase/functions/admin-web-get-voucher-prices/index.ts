// admin-web-get-voucher-prices — the voucher catalog, read-only, for Admin ›
// Payments › Vouchers (MESITA-3918, Pato: "must not be directly configurable
// but must be visible"). One row per voucher: its bonus, its wait, whether it
// is on sale, and its price in every currency that sells vouchers
// (VOUCHER_PRICE_CENTS, MESITA-3917). The prices change only in code.
// MESITA-5134: the bonuses are THE PACKAGE, the cashback_defaults row that
// Admin › Offers edits for every place (admin-web-save-cashback-defaults);
// each voucher also names its size and its price multiplier
// (VOUCHER_SIZES: Welcome and Small ×1, Medium ×10, Big ×100 the base).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { UNSUPPORTED_COUNTRIES, VOUCHER_CATALOG, VOUCHER_CURRENCY_LIST, VOUCHER_PRICE_CENTS, VOUCHER_SIZES, voucherBonusBps, voucherBonusCents } from "../_shared/wallet/money.ts";
import { MONEY_VOUCHER_KEYS, NOT_YET_SELLABLE } from "../_shared/wallet/money-state.ts";
import { readCashbackDefaults, readPreviewOrder, voucherBonusFrom } from "../_shared/wallet/cashback.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { readFeeTerms } from "../_shared/business/credit-lines.ts";

serveJson("admin-web-get-voucher-prices", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  // MESITA-4700: the package Admin › Offers edits; null when the read fails
  // (the card says so rather than show a wrong rate; the catalog falls back).
  const cashback_defaults = await readCashbackDefaults(ctx.admin).catch((err) => {
    console.error("[admin-web-get-voucher-prices] cashback_defaults", errorMessage(err));
    return null;
  });
  const bonus = voucherBonusFrom(cashback_defaults);
  // MESITA-5158: the Prepay preview's order (Admin › Offers edits it).
  const preview_order = await readPreviewOrder(ctx.admin);
  const currencies = Object.keys(VOUCHER_PRICE_CENTS).map((c) => c.toUpperCase());
  const vouchers = MONEY_VOUCHER_KEYS.map((key) => ({
    key,
    size: VOUCHER_SIZES[key].size,
    multiplier: VOUCHER_SIZES[key].multiplier,
    kind: VOUCHER_CATALOG[key].kind,
    bonus_bps: voucherBonusBps(key, bonus),
    available_after_sec: VOUCHER_CATALOG[key].available_after_sec,
    // MESITA-5145: the bonus's own wait (what was paid is spendable at once).
    bonus_after_sec: VOUCHER_CATALOG[key].bonus_after_sec,
    on_sale: !NOT_YET_SELLABLE[key],
    prices: Object.fromEntries(
      Object.entries(VOUCHER_PRICE_CENTS).map(([cur, table]) => [
        cur.toUpperCase(),
        { price_cents: table[key], credit_cents: table[key] + voucherBonusCents(key, cur, bonus) },
      ]),
    ),
  }));
  // MESITA-3919: the currencies, and which of them sell today. `small` is
  // the base (Welcome's and Small's price), `big` Big's (×100).
  const currency_list = VOUCHER_CURRENCY_LIST.map((r) => ({
    code: r.code,
    country: r.country,
    small: r.small,
    big: r.small * VOUCHER_SIZES.voucher_5000.multiplier,
    selling: r.code.toLowerCase() in VOUCHER_PRICE_CENTS,
  }));
  // MESITA-5409: Mesita's fee today and its range (Admin › Offers edits them).
  const fee = await readFeeTerms(ctx.admin);
  return json({ ok: true, currencies, fee_bps: fee.fee_bps, fee_range: fee, vouchers, currency_list, unsupported: UNSUPPORTED_COUNTRIES, cashback_defaults, preview_order });
});

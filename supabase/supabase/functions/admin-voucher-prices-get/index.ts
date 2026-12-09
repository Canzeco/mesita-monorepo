// Supabase Edge Function — admin-voucher-prices-get
//
// admin-voucher-prices-get — the voucher catalog, read-only, for Admin ›
// Offers (MESITA-3918). One row per voucher: its bonus, its wait, whether it
// is on sale, and its price in every currency that sells vouchers
// (MESITA-3917).
// MESITA-5551 (Pato, 2026-12-04, reversing MESITA-3918's "must not be
// directly configurable"): THE PRICES ARE CONFIGURATION, the package row's
// base per currency and multiplier per voucher; VOUCHER_PRICE_CENTS is only
// their seed and fallback. This door still only reads; `prices_stored` is
// false when the read failed and the answer shows the code's prices.
// MESITA-5586: Admin › Offers edits them (admin-cashback-defaults-save), so
// the answer carries what is stored, not only what it computes to:
// `price_config` is the stored base per currency (centavos, lower-case code)
// and the four stored multipliers, in the save's own body shape, null when
// the read failed (the card stays read-only); `price_limits` are the save's
// ranges and Stripe's cap (99,999,999), so the screen names a broken rule
// from the server's numbers. Each voucher's `multiplier` is its stored one.
// MESITA-5634: `price_stamp` is the stored prices as one opaque string; a
// price save sends it back as `expected_price_stamp` and is refused (409)
// when the stored prices are no longer those. `price_limits.base_floor_cents`
// is Stripe's minimum charge per selling currency, the least a base may be.
// MESITA-6016: `package_stamp` (the five stored rates) and `fee_stamp`
// (Mesita's stored fee range and fee today) work the same way: a bonus save
// sends `expected_package_stamp`, a fee save `expected_fee_stamp`.
// MESITA-5134: the bonuses are THE PACKAGE, the cashback_defaults row that
// Admin › Offers edits for every place (admin-cashback-defaults-save);
// each voucher also names its size.
//
// Response: { ok: true, currencies, fee_bps, fee_range, vouchers, currency_list,
//             unsupported, cashback_defaults, preview_order, prices_stored,
//             price_config: { voucher_base_cents: { mxn, usd, cad }, welcome_price_mult,
//                             small_price_mult, medium_price_mult, big_price_mult } | null,
//             price_stamp: string | null, package_stamp: string | null, fee_stamp: string,
//             price_limits: { base_min_cents, base_max_cents, mult_max, price_max_cents,
//                             base_floor_cents: { mxn, usd, cad } } }
// Super-admins only. The body lives in _shared/wallet/voucher-prices-admin.ts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { adminVoucherPrices } from "../_shared/wallet/voucher-prices-admin.ts";

serveJson("admin-voucher-prices-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return json({ ok: true, ...(await adminVoucherPrices(ctx.admin)) });
});

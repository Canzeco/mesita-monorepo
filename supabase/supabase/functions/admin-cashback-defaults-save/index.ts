// Supabase Edge Function — admin-cashback-defaults-save
//
// admin-cashback-defaults-save — the one door onto THE PACKAGE (MESITA-5134,
// Pato, 2026-11-28: "only one package fits all"): the five numbers every
// place gives, saved for all places at once in the cashback_defaults row
// (MESITA-4700). No place tunes anything; its own columns are parked.
//
// The numbers: cashback (returning_bps) and the four voucher bonuses
// (welcome_bonus_bps, small_bonus_bps, medium_bonus_bps, big_bonus_bps), in
// basis points. Each is optional (absent keeps the saved one); the whole
// package must keep the credits agreement's ceilings and the ladder (each
// bonus 0..+50 %, cashback 1..10 % and below Small's bonus, Welcome ≥ Small,
// Small ≤ Medium ≤ Big), the same rules as the row's CHECKs. An older
// console's welcome_bps, cap_cents or VIP rates are ignored (MESITA-5455:
// the VIP columns are never written; welcome_bps is no column).
//
// Every save writes the old and the new row, who and when to
// cashback_defaults_history (an AFTER UPDATE trigger, so the save and its
// history row are one statement): the undo. A change applies to vouchers
// bought and bills confirmed after it; credit already held stays as it was.
//
// MESITA-5409: Mesita's voucher fee range and fee today (voucher_fee_min_bps,
// voucher_fee_max_bps, voucher_fee_bps), each optional, 0 ≤ min ≤ current ≤
// max ≤ 2000. A place pays the fee clamped to its newest signed credit line's
// range; a new line discloses the range of the day it is signed.
//
// MESITA-5586: THE VOUCHER PRICES (configuration since MESITA-5551): the base
// per currency (voucher_base_cents, centavos by lower-case code; a currency
// left out keeps its saved base) and the four multipliers (welcome_price_mult,
// small_price_mult, medium_price_mult, big_price_mult), each optional. What
// is sent is merged over the saved prices and the whole is checked: base
// 1.00..10,000.00 for exactly the selling currencies, multiplier 1..1000,
// Small ≤ Medium ≤ Big, and NO base × multiplier above 99,999,999 centavos,
// the most Stripe charges. A save with no price key writes no price column.
// MESITA-5634: no base below Stripe's minimum charge for its currency
// (MIN_CHARGE_CENTS: MX$10.00, US$0.50, CA$0.50). A price save MUST carry
// `expected_price_stamp`, the `price_stamp` admin-voucher-prices-get answered:
// absent, or no longer the stored prices' stamp, answers 409 config_conflict
// and writes nothing. The prices are written as an UPDATE of the stored row,
// only if no save landed since this one read it (else 409), so the CHECKs
// judge the stored row with the sent keys laid over it, and each broken rule
// answers its own sentence. A new price is the
// price at the next read; a purchase already opened keeps its own, and an
// open page gets 409 price_changed from the buy.
//
// MESITA-6016: the bonuses and the fee get the same guard. A save carrying a
// rate MUST carry `expected_package_stamp` (admin-voucher-prices-get's
// `package_stamp`), one carrying a fee number `expected_fee_stamp`
// (`fee_stamp`): absent, or no longer the stored section's, answers 409
// config_conflict and writes nothing. Every save is an UPDATE conditional on
// the row its one read saw (an insert only when there is no row).
//
// Body: { returning_bps?, welcome_bonus_bps?, small_bonus_bps?, medium_bonus_bps?, big_bonus_bps?,
//         preview_order?, voucher_fee_min_bps?, voucher_fee_max_bps?, voucher_fee_bps?,
//         voucher_base_cents?: { mxn?, usd?, cad? }, welcome_price_mult?, small_price_mult?,
//         medium_price_mult?, big_price_mult?, expected_price_stamp?, expected_package_stamp?,
//         expected_fee_stamp? }
//         (expected_price_stamp is required with any price key, expected_package_stamp with any
//         rate, expected_fee_stamp with any fee number)
//         (MESITA-5158: the four voucher keys once each; absent keeps the saved order)
// Response: { ok: true, cashback_defaults, price_stamp, package_stamp, fee_stamp } (the row: rates,
//           order, fee and the five price columns; each stamp is the next save's expected one)
//   400 { code: invalid_package, error } (the sentence names the rule, shown as is)
//   400 { code: invalid_prices, error } (the sentence names the price rule, shown as is)
//   400 { code: out_of_range, field, min, max, error } (the fee inputs)
//   409 { code: config_conflict, error } (a price, rate or fee save with no stamp or a stale
//       one, or any save another save landed under)
//   500 { code: internal, request_id }
// Super-admins only.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { saveCashbackDefaults } from "../_shared/wallet/cashback-save.ts";

serveJson("admin-cashback-defaults-save", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await saveCashbackDefaults({ admin: ctx.admin, user: ctx.user }, bodyRes.body);
});

// admin-web-save-cashback-defaults — the one door onto THE PACKAGE (MESITA-5134,
// Pato, 2026-11-28: "only one package fits all"): the five numbers every
// place gives, saved for all places at once in the cashback_defaults row
// (MESITA-4700). No place tunes anything; its own columns are parked.
//
// The numbers: cashback (returning_bps) and the four voucher bonuses
// (welcome_bonus_bps, small_bonus_bps, medium_bonus_bps, big_bonus_bps), in
// basis points. Each is optional (absent keeps the saved one); the whole
// package must keep the credits agreement's ceilings and the ladder (each
// bonus 0..+50 %, cashback 1..10 % and below Small's bonus, Welcome ≥ Small,
// Small ≤ Medium ≤ Big), the same rules as the row's CHECKs. Welcome's
// cashback is written 0; an older console's welcome_bps, cap_cents or VIP
// rates are ignored (MESITA-5455: the VIP columns are never written).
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
// Body: { returning_bps?, welcome_bonus_bps?, small_bonus_bps?, medium_bonus_bps?, big_bonus_bps?,
//         preview_order?, voucher_fee_min_bps?, voucher_fee_max_bps?, voucher_fee_bps? }
//         (MESITA-5158: the four voucher keys once each; absent keeps the saved order)
// Response: { ok: true, cashback_defaults }
//   400 { code: invalid_package, error } (the sentence names the rule, shown as is)
//   400 { code: out_of_range, field, min, max, error } (the fee inputs)
//   500 { code: internal, request_id }
// Super-admins only.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { saveCashbackDefaults } from "../_shared/wallet/cashback-save.ts";

serveJson("admin-web-save-cashback-defaults", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await saveCashbackDefaults({ admin: ctx.admin, user: ctx.user }, bodyRes.body);
});

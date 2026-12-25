// Supabase Edge Function — admin-special-advances-list
//
// MESITA-7718: one place's Mesita Capital, or every place's when the body
// names none, in the payments mode, newest first (special_advances_list):
// what Mesita paid, the credit the place sells for it (face), the credit
// sold so far, each advance's status and its purchases, and per place its
// Mesita Capital, what uses it and what is owed either way. It carries the
// payments' references: Admin only, and none is logged.
//
// Auth: verify_jwt = true + requireAdminRequest (super_admins only).
// While the flag `special_vouchers` is off it answers 409 special_off and
// calls nothing. The body is read and checked in
// _shared/admin/special-advances.ts, which makes the one SQL call.
//
// Body: { place_id?: uuid }
// Response (SpecialAdvancesList, _shared/admin/special-advances.ts):
//   { ok: true, livemode, flag_on, collect_special_share,
//     config: { bonus_bps, place_share_bps },
//     places: [{ place_id, place_name, currency, limit_cents, linked_owed_cents,
//       in_flight_cents, open_face_cents, max_face_cents, stop, selling,
//       payee_stripe_account_id (who a new advance is paid to: the place's
//       own Stripe account; null with payee_stop no_payee_account or
//       payee_not_confirmed), share_owed_cents, share_return_owed_cents }],
//     advances: [{ id, place_id, place_name, status, selling, currency,
//       paid_cents, face_cents, sold_cents, remaining_face_cents,
//       over_face_cents, special_small_left, special_big_left, paid_reference,
//       payee_stripe_account_id, payee_owner_id, closed_reason, closed_at, created_by, created_at, updated_at,
//       purchases: [{ id, voucher, status, amount_cents, bonus_cents,
//         credit_cents, given_back_cents, share_cents, share_owed,
//         share_return_owed, share_return_settled_cents, ... }] }] }
// Errors: bad_request 400 (field) · special_off 409
//
// Example request:
//   { "place_id": "5b0b7d0e-7a52-4a55-9a53-0c1f6d1c2a11" }
// Example response:
//   { "ok": true, "livemode": false, "flag_on": true, "collect_special_share": false,
//     "config": { "bonus_bps": 3333, "place_share_bps": 1000 },
//     "places": [{ "place_id": "5b0b7d0e-7a52-4a55-9a53-0c1f6d1c2a11", "currency": "mxn", "limit_cents": 20000000,
//       "open_face_cents": 1973334, "max_face_cents": 18000000, "stop": null, "selling": false,
//       "share_owed_cents": 0, "share_return_owed_cents": 0 }],
//     "advances": [{ "id": "7a1c2e9e-5d0f-4a39-9d0e-3f1f6a2b4c55", "status": "selling", "selling": false,
//       "currency": "mxn", "paid_cents": 1000000, "face_cents": 2000000, "sold_cents": 26666,
//       "remaining_face_cents": 1973334, "over_face_cents": 0, "special_small_left": 74, "special_big_left": 7,
//       "purchases": [] }] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listSpecialAdvances } from "../_shared/admin/special-advances.ts";

serveJson("admin-special-advances-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await listSpecialAdvances(ctx.admin, bodyRes.body, ctx.user.id);
});

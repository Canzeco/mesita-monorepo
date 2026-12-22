// Supabase Edge Function — admin-special-share-settle
//
// MESITA-7718: store that Mesita paid a place back what it was owed of
// Mesita's share on one Special purchase, after a refund or a lost dispute
// (special_share_return_settle). This door moves no money: the payment was
// made outside Mesita, and `reference` is the bank's reference for it:
// stored, never logged. Automatic return is not built (docs/future).
//
// Auth: verify_jwt = true + requireAdminRequest (super_admins only).
// While the flag `special_vouchers` is off it answers 409 special_off and
// calls nothing. The body is read and checked in
// _shared/admin/special-advances.ts, which makes the one SQL call.
//
// Body: { purchase_id: uuid, reference: string (1 to 200),
//   expected_cents: whole number over 0, the amount the admin confirmed }
// Response: what special_share_return_settle answers,
//   { ok: true, purchase_id, place_id, settled_cents, ... }
// Errors: bad_request 400 (field) · reference_required 400 · not_found 404 ·
//   special_off 409 · not_special 409 · nothing_owed 409 ·
//   amount_changed 409 (share_return_owed_cents: what is owed now; nothing is
//   written)
//
// Example request:
//   { "purchase_id": "0f2f4f1e-6a0e-4d0b-8c53-2b1d5a7e9c33", "reference": "SPEI 2027-03-02 0044",
//     "expected_cents": 18000 }
// Example response:
//   { "ok": true, "purchase_id": "0f2f4f1e-6a0e-4d0b-8c53-2b1d5a7e9c33",
//     "place_id": "5b0b7d0e-7a52-4a55-9a53-0c1f6d1c2a11", "settled_cents": 18000 }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { settleSpecialShareReturn } from "../_shared/admin/special-advances.ts";

serveJson("admin-special-share-settle", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await settleSpecialShareReturn(ctx.admin, bodyRes.body, ctx.user.id);
});

// Supabase Edge Function — admin-special-advance-record
//
// MESITA-7718: store a Mesita Capital purchase Mesita already paid a place, outside
// Mesita (special_advance_record). This door moves no money: it records the
// payment and opens that much Special credit (face) for the place to sell.
// The place needs live Mesita Capital with room for the face.
// paid_reference is the bank's reference: stored, never logged.
// One payee (MESITA-7767): payee_stripe_account_id is who was paid, the
// place's own Stripe account as admin-special-advances-list answered it
// (places[].payee_stripe_account_id). Required; any other account is refused.
//
// Auth: verify_jwt = true + requireAdminRequest (super_admins only).
// While the flag `special_vouchers` is off it answers 409 special_off and
// calls nothing. The body is read and checked in
// _shared/admin/special-advances.ts, which makes the one SQL call.
//
// Body: { place_id: uuid, paid_cents: int > 0, face_cents?: int >= paid_cents
//   (left out: twice paid_cents), paid_reference: string (1 to 200),
//   payee_stripe_account_id: "acct_..." }
//   amounts in the place's currency's hundredths
// Response: what special_advance_record answers, { ok: true, advance_id, ... }
// Errors: bad_request 400 (field) · bad_amount 400 · reference_required 400 ·
//   payee_required 400 · not_found 404 · special_off 409 · no_account 409 ·
//   no_payee_account 409 (no Stripe account of its own in this mode) ·
//   payee_not_confirmed 409 (no owner, or the owner has not confirmed it) ·
//   payee_mismatch 409 (payee_stripe_account_id: the place's account now) ·
//   no_special_line 409 ·
//   currency_mismatch 409 · duplicate_reference 409 (advance_id: one advance
//   per place, mode and reference, so a second click records nothing) ·
//   special_limit_exceeded 409 (with the room there is)
//
// Example request:
//   { "place_id": "5b0b7d0e-7a52-4a55-9a53-0c1f6d1c2a11", "paid_cents": 1000000,
//     "face_cents": 2000000, "paid_reference": "SPEI 2027-02-11 0001",
//     "payee_stripe_account_id": "acct_1PExampleExample" }
// Example response:
//   { "ok": true, "advance_id": "7a1c2e9e-5d0f-4a39-9d0e-3f1f6a2b4c55" }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { recordSpecialAdvance } from "../_shared/admin/special-advances.ts";

serveJson("admin-special-advance-record", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await recordSpecialAdvance(ctx.admin, bodyRes.body, ctx.user.id);
});

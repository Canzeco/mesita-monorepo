// Supabase Edge Function — admin-special-advance-status
//
// MESITA-7718: pause, resume or close one Mesita Capital purchase
// (special_advance_set_status). Paused, it sells nothing and can resume.
// Closed, it sells nothing again, ever; credit already sold stays the
// guests'.
//
// Auth: verify_jwt = true + requireAdminRequest (super_admins only).
// While the flag `special_vouchers` is off it answers 409 special_off and
// calls nothing. The body is read and checked in
// _shared/admin/special-advances.ts, which makes the one SQL call.
//
// Body: { advance_id: uuid, action: "pause" | "resume" | "close",
//   reason?: string (1 to 500; required for close) }
// Response: what special_advance_set_status answers,
//   { ok: true, already, advance_id, status, ... }   (already: it was in
//   that state; nothing was written)
// Errors: bad_request 400 (field) · reason_required 400 · not_found 404 ·
//   special_off 409 · advance_closed 409 · not_paused 409 (status)
//
// Example request:
//   { "advance_id": "7a1c2e9e-5d0f-4a39-9d0e-3f1f6a2b4c55", "action": "pause", "reason": "The place asked to stop for a week" }
// Example response:
//   { "ok": true, "already": false, "advance_id": "7a1c2e9e-5d0f-4a39-9d0e-3f1f6a2b4c55", "status": "paused" }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { setSpecialAdvanceStatus } from "../_shared/admin/special-advances.ts";

serveJson("admin-special-advance-status", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await setSpecialAdvanceStatus(ctx.admin, bodyRes.body, ctx.user.id);
});

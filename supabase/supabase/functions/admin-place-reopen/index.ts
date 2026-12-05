// Supabase Edge Function — admin-place-reopen
//
// MESITA-5906 (Genesis A5; follow-up of MESITA-5579): Mesita reopens a
// closed place. One call clears places.closed_at, closed_by and closed_note
// (admin_reopen_place). Mesita's two switches stay off: Admin turns each back
// on with admin-place-offers-set, which refuses a place while it is closed.
// No money moves.
//
// Body:     { place_id, note: string (1 to 500) }
// Response: { ok: true, place_id, reopened_at, reopened_by, was_closed_at,
//             note, admin_vouchers_off, admin_pay_off }
// Errors:   bad_request 400 · note_required 400 · not_found 404 ·
//           not_closed 409
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { reopenPlace } from "../_shared/business/place-closure.ts";

serveJson("admin-place-reopen", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await reopenPlace(ctx.admin, ctx.user, bodyRes.body, "admin-place-reopen");
});

// Supabase Edge Function — admin-place-close
//
// MESITA-5579 (Genesis A5, build task 2): Mesita closes a place. One
// transaction stores who, when and the note on the place and turns both of
// Mesita's switches off (place_settings.admin_vouchers_off and admin_pay_off,
// MESITA-5557), so no voucher sells and no bill opens there. No money moves;
// admin-place-closure-statement-get answers what the place owes.
//
// Body:     { place_id, note: string (1 to 500) }
// Response: { ok: true, place_id, closed_at, closed_by, closed_note,
//             admin_vouchers_off: true, admin_pay_off: true }
// Errors:   bad_request 400 · note_required 400 · not_found 404 ·
//           already_closed 409 (with the stored closed_at, closed_by, closed_note)
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { closePlace } from "../_shared/business/place-closure.ts";

serveJson("admin-place-close", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await closePlace(ctx.admin, ctx.user, bodyRes.body, "admin-place-close");
});

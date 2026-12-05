// Supabase Edge Function — admin-partner-code-deactivate
//
// MESITA-5726 (Genesis I2, I5, point 20): Pato turns a partner code off from
// Admin › Manage › Partners. The code then answers not_found at the check, so
// no new purchase can use it; commissions already recorded stay. It does not
// turn back on: the partner creates a new code. Logged in
// admin_operator_events (verb update, action partner_code_deactivate) naming
// the admin and the code. A second call changes and logs nothing.
// super_admins only. The work is _shared/partners/admin.ts.
//
// Body: { code_id: uuid }
// Response: { ok: true, code_id, code, deactivated_at, already }
//         | 400 bad_request | 401 signed out | 403 not a super-admin | 404 not_found

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { deactivatePartnerCode } from "../_shared/partners/admin.ts";

serveJson("admin-partner-code-deactivate", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await deactivatePartnerCode(ctx.admin, ctx.user, bodyRes.body);
});

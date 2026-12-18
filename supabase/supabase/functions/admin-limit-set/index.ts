// Supabase Edge Function — admin-limit-set
//
// MESITA-5736 (Genesis M3, point 24): Pato changes one limit's number, or
// switches it on or off, from Admin › Etcetera. The save lands only on the
// version the page read (its updated_at), else 409. The number is a whole
// number from 1 to the key's ceiling; anything else is 400 and writes
// nothing. The window is not editable. Each change is logged in
// admin_operator_events naming the admin, the limit, and the old and new
// number. limit_take reads the new number on the next take. super_admins
// only. The work is _shared/admin/limits.ts.
//
// Body: { key, updated_at, max?: integer, enabled?: boolean } (max, enabled or both)
// Response: { ok: true, limit: { key, max, window_seconds, enabled, updated_at }, changed }
//         | 400 bad_request | 401 signed out | 403 not a super-admin
//         | 404 not_found (no row) | 409 config_conflict (stale updated_at)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { setLimitForAdmin } from "../_shared/admin/limits.ts";

serveJson("admin-limit-set", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await setLimitForAdmin(ctx.admin, ctx.user, bodyRes.body);
});

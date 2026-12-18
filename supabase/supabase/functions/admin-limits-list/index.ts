// Supabase Edge Function — admin-limits-list
//
// MESITA-5736 (Genesis M3, point 24): Admin › Etcetera reads every limit: its
// plain-English name, number, window, whether it is on, when it last
// changed, the highest number the console may set, its hits in the last 24
// hours and 7 days, and the last 50 hits of all limits (key, time, the
// subject as stored: an id or a hash). super_admins only. The work is
// _shared/admin/limits.ts.
//
// Body: {}
// Response: { ok: true, limits: [{ key, name, max, window_seconds, enabled,
//             updated_at, ceiling, hits_24h, hits_7d }],
//             hits: [{ key, at, subject }], hitsCap }
//   hitsCap is how many recent hits `hits` holds at most (MESITA-6015).
//         | 401 signed out | 403 not a super-admin

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listLimitsForAdmin } from "../_shared/admin/limits.ts";

serveJson("admin-limits-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listLimitsForAdmin(ctx.admin);
});

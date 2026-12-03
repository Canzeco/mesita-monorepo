// Supabase Edge Function — admin-web-list-managers
//
// Admin › Manage › Managers (MESITA-5386): every person who manages a place
// on Mesita Business — one row per person and place, revoked rows left out,
// newest first — with the place, role, how they proved it, and when it
// expires. Read-only; super-admin only.
//
// Body: {}
// Response: { ok: true, managers: ManagerRow[] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listManagers } from "../_shared/admin/people-list.ts";

serveJson("admin-web-list-managers", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listManagers(ctx.admin);
});

// Supabase Edge Function — admin-logs-list
//
// Recent app lines from the enrichment workflow. Super-admin only. The
// Render key stays here; the console never calls Render itself.
//
// Body: none. No Render key: 500 "Server misconfigured".

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { renderApiKey } from "../_shared/enrich/enrich-start.ts";
import { listEnrichmentLogs } from "../_shared/admin/render-logs.ts";

serveJson("admin-logs-list", async (req) => {
  const ctx = await requireAdminRequest(req, "Only admins can read logs.");
  if (ctx instanceof Response) return ctx;

  const key = renderApiKey(Deno.env);
  if (!key) return json({ ok: false, error: "Server misconfigured" }, 500);

  return await listEnrichmentLogs(key);
});

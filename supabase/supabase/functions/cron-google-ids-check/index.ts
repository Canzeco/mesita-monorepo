// Supabase Edge Function — cron-google-ids-check (internal)
//
// MESITA-7107: pg_cron calls it once a day (job `check-google-ids`, 09:35
// UTC). It asks Google whether the Place IDs nobody confirmed in six months
// still exist (_shared/places/google-ids-check.ts). A run where every place
// failed answers 503, so cron_http_failures_scan lists it.
//
// Kill switch: select cron.unschedule('check-google-ids');
//
// Body: {} · Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { readGooglePlacesKey } from "../_shared/integrations/google/google-places.ts";
import { runGoogleIdsCheck } from "../_shared/places/google-ids-check.ts";

serveJson("cron-google-ids-check", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const key = readGooglePlacesKey();
  if (!key.ok) return json({ ok: false, code: "server_missing_key" }, 503);
  const report = await runGoogleIdsCheck(ctx.admin, key.key, "cron-google-ids-check");
  console.log("[cron-google-ids-check]", JSON.stringify(report));
  const allFailed = report.failed > 0 && report.confirmed + report.repaired + report.waiting === 0;
  return json({ ok: !allFailed, ...report }, allFailed ? 503 : 200);
});

// Supabase Edge Function — cron-adds-alarm (internal)
//
// MESITA-6478 (pricing plan step 3, F3): pg_cron calls it once a week (job
// `alarm-adds`, Mondays 15:05 UTC; kill switch:
// select cron.unschedule('alarm-adds')). One pass
// (_shared/places/adds-alarm.ts):
//   1. places added in the last 14 days and in the 4 weeks before (the add
//      funnel's place_added rows, every door);
//   2. no alarm (adds held, or the baseline is under 4 per 14 days): 200;
//   3. the alarm: one Linear issue for Pato with the numbers (LINEAR_API_KEY,
//      LINEAR_TEAM_ID default the Mesita team, LINEAR_ASSIGNEE_ID optional).
// Fails closed: with no LINEAR_API_KEY, or a Linear refusal, nothing is
// filed, an error line carries the numbers, and the answer is 503 so
// cron_http_failures_scan lists the run. Nothing here changes any switch.
//
// Body: {} · Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import {
  addsAlarmVerdict,
  alarmIssue,
  fileLinearIssue,
  MESITA_LINEAR_TEAM,
  readAddsCounts,
} from "../_shared/places/adds-alarm.ts";

serveJson("cron-adds-alarm", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const nowMs = Date.now();

  const verdict = addsAlarmVerdict(await readAddsCounts(ctx.admin, nowMs));
  const numbers = { recent: verdict.recent, baseline: verdict.baseline, expected: verdict.expected, drop_pct: verdict.dropPct };
  const apiKey = Deno.env.get("LINEAR_API_KEY") || null;
  if (!verdict.ring) {
    console.log("[cron-adds-alarm] quiet", JSON.stringify({ ...numbers, linear_key: apiKey !== null }));
    return json({ ok: true, alarm: false, ...numbers });
  }

  const filed = await fileLinearIssue(alarmIssue(verdict, nowMs), {
    apiKey,
    teamId: Deno.env.get("LINEAR_TEAM_ID") || MESITA_LINEAR_TEAM,
    assigneeId: Deno.env.get("LINEAR_ASSIGNEE_ID") || null,
  });
  if (!filed.filed) {
    console.error(`[cron-adds-alarm] ${filed.code}`, JSON.stringify({ ...numbers, error: filed.error ?? null }));
    return json({ ok: false, alarm: true, filed: false, code: filed.code, ...numbers }, 503);
  }
  console.log("[cron-adds-alarm] filed", JSON.stringify({ ...numbers, issue: filed.identifier }));
  return json({ ok: true, alarm: true, filed: true, issue: filed.identifier, url: filed.url, ...numbers });
});

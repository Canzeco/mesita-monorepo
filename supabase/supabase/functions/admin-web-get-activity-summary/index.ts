// Supabase Edge Function — admin-web-get-activity-summary (MESITA-2745)
//
// Activity › Logs' Recent activity: guest opens of Google-only places and
// operator verbs, merged newest first. The counters it also answered left
// with Activity › Analytics (MESITA-3848). Super-admin only. Read-only.
//
// Local:  supabase functions serve admin-web-get-activity-summary
// Deploy: supabase functions deploy admin-web-get-activity-summary

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { readRecentActivity } from "../_shared/admin/activity-feed.ts";

const DEFAULT_WINDOW_DAYS = 30;
const MAX_WINDOW_DAYS = 90;

type Body = { windowDays?: number };

serveJson("admin-web-get-activity-summary", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const rawDays = bodyRes.body.windowDays;
  const windowDays = typeof rawDays === "number" && Number.isFinite(rawDays)
    ? Math.min(MAX_WINDOW_DAYS, Math.max(1, Math.floor(rawDays)))
    : DEFAULT_WINDOW_DAYS;

  return readRecentActivity(admin, windowDays);
});

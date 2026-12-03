// Supabase Edge Function — admin-web-build-visiting-hours (MESITA-5287)
//
// Super-admin only. Builds Visiting hours for ready places that have none:
// Google Popular Times through one Apify run with no reviews and no images,
// else an Enricher-model estimate
// (_shared/discovery/visiting-hours-build.ts). An explicit admin action, so it runs
// whatever the Deep Update switch says. Four places at a time; stops after
// 100 seconds. A place that fails is not retried in the same call.
//
// Body: { limit?: 1–100, default 20 }
// Response: { ok: true, built: { google, model }, failed, none, remaining }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { buildMissingVisitingHours } from "../_shared/discovery/visiting-hours-batch.ts";

serveJson("admin-web-build-visiting-hours", async (req) => {
  const ctx = await requireAdminRequest(req, "Only admins can build Visiting hours.");
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<{ limit?: number }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const raw = Number(bodyRes.body.limit ?? 20);
  const limit = Number.isFinite(raw) ? Math.min(100, Math.max(1, Math.floor(raw))) : 20;

  return buildMissingVisitingHours(admin, user, limit);
});

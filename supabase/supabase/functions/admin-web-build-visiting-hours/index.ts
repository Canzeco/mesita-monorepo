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
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { buildVisitingHours } from "../_shared/discovery/visiting-hours-build.ts";
import { recordAdminOperatorEvent } from "../_shared/places/admin-operator-events.ts";

const BUDGET_MS = 100_000;
const CONCURRENCY = 4;

serveJson("admin-web-build-visiting-hours", async (req) => {
  const ctx = await requireAdminRequest(req, "Only admins can build Visiting hours.");
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<{ limit?: number }>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const raw = Number(bodyRes.body.limit ?? 20);
  const limit = Number.isFinite(raw) ? Math.min(100, Math.max(1, Math.floor(raw))) : 20;

  const { data, error } = await admin
    .from("profiles")
    .select("id")
    .eq("state", "active")
    .eq("content_state", "ready")
    .is("visiting_hours", null)
    .order("id")
    .limit(500);
  if (error) return json({ ok: false, error: error.message }, 500);
  const ids = (data ?? []).map((r) => String((r as { id: string }).id));
  const batch = ids.slice(0, limit);

  const started = Date.now();
  const built = { google: 0, model: 0 };
  let failed = 0;
  let none = 0;
  let tried = 0;
  for (let i = 0; i < batch.length; i += CONCURRENCY) {
    if (Date.now() - started > BUDGET_MS) break;
    const chunk = batch.slice(i, i + CONCURRENCY);
    const outcomes = await Promise.all(
      chunk.map((id) => buildVisitingHours(admin, id, { fetchGoogle: true, allowModel: true })),
    );
    tried += chunk.length;
    for (const o of outcomes) {
      if (o === "google" || o === "model") built[o]++;
      else if (o === "failed") failed++;
      else none++;
    }
  }
  const remaining = ids.length - tried;
  await recordAdminOperatorEvent(admin, {
    verb: "update",
    outcome: "succeeded",
    placeId: null,
    actorUserId: user.id,
    source: "admin-web-build-visiting-hours",
    detail: { kind: "visiting_hours", built, failed, none, remaining },
  });
  return json({ ok: true, built, failed, none, remaining });
});

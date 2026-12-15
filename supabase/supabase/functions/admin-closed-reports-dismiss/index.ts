// Supabase Edge Function — admin-closed-reports-dismiss
//
// MESITA-7097: staff checked a reported place and it is still open. Its
// waiting reports leave the list; the place does not change.
//
// Body:     { place_id }
// Response: { ok: true, dismissed }
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { dismissClosedReports } from "../_shared/places/closed-reports.ts";
import { isUuid } from "../_shared/places/place-id.ts";

serveJson("admin-closed-reports-dismiss", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_request", error: "place_id is required" }, 400);
  const res = await dismissClosedReports(ctx.admin, ctx.user.id, placeId);
  return res.ok ? json(res) : json({ ok: false, error: `place_closed_reports: ${res.detail}` }, 500);
});

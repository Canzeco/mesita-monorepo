// Supabase Edge Function — admin-report-resolve
//
// MESITA-7148: Admin › Reports "Resolve": records who answered a report and
// what they did. It moves no money and changes no place or guest. A closed
// place's report is answered "Still open", with every other open closed report
// of that place, as on Closures; closing the place is admin-place-close.
//
// Body:     { report_id: uuid, note: string (1–500) }
// Response: { ok: true, resolved } (how many reports it answered)
// Errors:   bad_request 400 · note_required 400 · not_found 404 ·
//   already_resolved 409 · 500 on a database failure
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { resolveReport } from "../_shared/reports/reports.ts";

serveJson("admin-report-resolve", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { report_id: id, note: raw } = bodyRes.body;
  if (!isUuid(id)) return json({ ok: false, code: "bad_request", error: "report_id is required" }, 400);
  const note = typeof raw === "string" ? raw.trim() : "";
  if (note.length < 1 || note.length > 500) {
    return json({ ok: false, code: "note_required", error: "Write a note (up to 500 characters) saying what you did." }, 400);
  }
  const res = await resolveReport(ctx.admin, ctx.user.id, id, note);
  if (res.ok) return json(res);
  if (res.code === "not_found") return json({ ok: false, code: "not_found", error: "No report with that id." }, 404);
  if (res.code === "already_resolved") return json({ ok: false, code: "already_resolved", error: "That report is already resolved." }, 409);
  return json({ ok: false, error: `reports: ${res.detail}` }, 500);
});

// Supabase Edge Function — admin-closed-reports-dismiss
//
// MESITA-7097: staff checked a reported place and it is still open. Its
// waiting reports leave the list; the place does not change.
//
// MESITA-7658: with `signal: "credits"` it answers the waiting reports that the
// place refused its guests' credit instead, and then a note is required.
//
// Body:     { place_id, signal?: "closed" | "credits", note? }
// Response: { ok: true, dismissed } · 400 bad_request, note_required
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { resolveCreditsReports, resolveStillOpen } from "../_shared/reports/reports.ts";

serveJson("admin-closed-reports-dismiss", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_request", error: "place_id is required" }, 400);
  const signal = bodyRes.body.signal ?? "closed";
  if (signal !== "closed" && signal !== "credits") return json({ ok: false, code: "bad_request", error: "signal must be closed or credits" }, 400);
  const raw = bodyRes.body.note;
  const note = typeof raw === "string" ? raw.trim() : "";
  if (note.length > 500 || (signal === "credits" && !note)) {
    return json({ ok: false, code: "note_required", error: "Write a note of up to 500 characters." }, 400);
  }
  const res = signal === "credits"
    ? await resolveCreditsReports(ctx.admin, ctx.user.id, placeId, note)
    : await resolveStillOpen(ctx.admin, ctx.user.id, placeId, note || null);
  return res.ok ? json(res) : json({ ok: false, error: `reports: ${res.detail}` }, 500);
});

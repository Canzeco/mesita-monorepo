// Supabase Edge Function — consumer-place-report
//
// MESITA-7097, MESITA-7392: a signed-in guest reports a place (the place
// screen's three dots): what is wrong, and a note. It changes nothing by
// itself: Admin › Reports lists it, and Closures too when the place closed.
//
// Body:     { place_id,
//             problem?: closed | wrong_info | wrong_photos | other (default
//               closed: what app builds before MESITA-7392 send),
//             note?: string (trimmed, at most 1,000 characters) }
// Response: { ok: true } (a second waiting "closed" of the same place is the first)
// Errors:   bad_request 400 · note_required 400 (other with no note) · note 400
//           (too long) · not_found 404 · too_many_reports 429
// The test guest's report is not stored.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { PLACE_PROBLEMS, type PlaceProblem, reportPlace } from "../_shared/places/place-reports.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { REPORT_NOTE_MAX, TOO_MANY_REPORTS } from "../_shared/reports/reports.ts";

serveJson("consumer-place-report", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, problem = "closed", note: raw } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_request", error: "place_id is required" }, 400);
  if (!(PLACE_PROBLEMS as readonly unknown[]).includes(problem)) {
    return json({ ok: false, code: "bad_request", error: "Unknown problem" }, 400);
  }
  const note = typeof raw === "string" ? raw.trim() : "";
  if (problem === "other" && !note) return json({ ok: false, code: "note_required", error: "Tell us what's wrong first." }, 400);
  if (note.length > REPORT_NOTE_MAX) return json({ ok: false, code: "note", error: "Keep it under 1,000 characters." }, 400);
  if (ctx.testGuest) return json({ ok: true });
  const res = await reportPlace(ctx.admin, ctx.user.id, placeId, problem as PlaceProblem, note || null);
  if (res.ok) return json({ ok: true });
  if (res.code === "not_found") return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
  if (res.code === "too_many_reports") return json(TOO_MANY_REPORTS, 429);
  return failWithRequestId("consumer-place-report", "Couldn't send the report. Try again.", res.detail ?? res.code, { place_id: placeId });
});

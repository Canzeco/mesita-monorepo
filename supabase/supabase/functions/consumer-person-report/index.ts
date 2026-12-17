// Supabase Edge Function — consumer-person-report
//
// A signed-in guest reports the person behind one Social event.
// Body: { place_id, kind, at, reason, note? }
//   reason harassment | spam | inappropriate | other, else 400 `reason`;
//   note trimmed, required for other (400 `note_required`), at most 500
//   characters (400 `note`). An event that names no one is 404
//   { ok: false, error } (no code); a bad place_id, kind or at is 400 and a
//   failed lookup 500, both with no code (MESITA-7075); yourself is 400
//   `yourself`; a failed insert is 500 with a requestId. Answer { ok: true }.
// The test guest's report is not stored. 20 reports an hour per guest, every
// category (429 too_many_reports); while a report is open, the same guest
// reporting the same person for the same reason again is that report.
// It lands on Admin › Reports (MESITA-7148).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { sendReport, TOO_MANY_REPORTS } from "../_shared/reports/reports.ts";
import { subjectOf } from "../_shared/social/social-subject.ts";

const REASONS = ["harassment", "spam", "inappropriate", "other"] as const;

serveJson("consumer-person-report", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, testGuest } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const reason = body.reason;
  if (typeof reason !== "string" || !REASONS.includes(reason as (typeof REASONS)[number])) {
    return json({ ok: false, code: "reason", error: "Pick a reason from the list." }, 400);
  }
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (reason === "other" && note.length === 0) return json({ ok: false, code: "note_required", error: "Say what happened." }, 400);
  if (note.length > 500) return json({ ok: false, code: "note", error: "Keep the note under 500 characters." }, 400);
  const subject = await subjectOf(admin, body.place_id, body.kind, body.at);
  if (!subject.ok) return json({ ok: false, error: subject.error }, subject.status);
  if (subject.id === user.id) return json({ ok: false, code: "yourself", error: "You can't report yourself." }, 400);
  if (testGuest) return json({ ok: true });
  const sent = await sendReport(admin, {
    category: "person_reported", sender: "guest", consumer_id: user.id, reported_id: subject.id, reason, note: note || null,
  });
  if (sent.ok) return json({ ok: true });
  if (sent.code === "too_many_reports") return json(TOO_MANY_REPORTS, 429);
  return failWithRequestId("consumer-person-report", "Couldn't send the report. Try again.", sent.detail ?? sent.code, { consumer_id: user.id });
});

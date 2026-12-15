// Supabase Edge Function — consumer-person-report
//
// A signed-in guest reports the person behind one Social event.
// Body: { place_id, kind, at, reason, note? }
//   reason harassment | spam | inappropriate | other, else 400 `reason`;
//   note trimmed, required for other (400 `note_required`), at most 500
//   characters (400 `note`). An event that names no one, or a bad place_id,
//   kind or at, is 404 { ok: false, error } (no code); yourself is 400
//   `yourself`; a failed insert is 500 with a requestId. Answer { ok: true }.
// The test guest's report is not stored. HOURLY_CAP reports an hour per guest
// (429 too_many_reports); the same guest reporting the same person for the
// same reason again is one report (unique index, 23505 answers ok).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { subjectOf } from "../_shared/social/social-subject.ts";

const HOURLY_CAP = 20;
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
  if (!subject.ok) return json({ ok: false, error: subject.error }, 404);
  if (subject.id === user.id) return json({ ok: false, code: "yourself", error: "You can't report yourself." }, 400);
  if (testGuest) return json({ ok: true });
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const count = await admin
    .from("social_reports")
    .select("id", { count: "exact", head: true })
    .eq("consumer_id", user.id)
    .gte("created_at", since);
  if (count.error) {
    console.error("[consumer-person-report] report_count", count.error.message);
  } else if ((count.count ?? 0) >= HOURLY_CAP) {
    console.warn("[consumer-person-report] too_many_reports", user.id);
    return json({ ok: false, code: "too_many_reports", error: "Too many reports. Try again later." }, 429);
  }
  const { error } = await admin.from("social_reports").insert({
    consumer_id: user.id,
    reported_id: subject.id,
    reason,
    note: note || null,
  });
  // 23505: the same report is already on file; one is enough.
  if (error && error.code !== "23505") {
    return failWithRequestId("consumer-person-report", "Couldn't send the report. Try again.", error.message, { consumer_id: user.id });
  }
  return json({ ok: true });
});

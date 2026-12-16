// Supabase Edge Function — consumer-report-send
//
// MESITA-7148: a signed-in guest tells Mesita that a place did not accept
// their credits, or sends feedback. It lands on Admin › Reports and changes
// nothing by itself. (A closed place is consumer-place-report; a person on
// Social is consumer-person-report.)
//
// Body: { category: "credits_not_accepted",
//         ticket_type: "visit" | "voucher", ticket_id: uuid   the guest's own
//           visit (consumer-visits-list tab_id) or voucher (purchase_id); the
//           place is the ticket's
//         | place_id: uuid,                                   with no ticket
//         note?: string }
//     | { category: "feedback", note: string }
//   note: trimmed, at most 1,000 characters.
// Response: { ok: true }
// Errors: bad_request 400 (category, ticket or place) · note_required 400
//   (feedback with no note) · note 400 (too long) · not_found 404 (no such
//   ticket of this guest, or place) · too_many_reports 429 (20 reports an hour,
//   every category) · 500 with a request_id
// The test guest's report is not stored.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { creditsReportSubject } from "../_shared/reports/guest-report.ts";
import { REPORT_NOTE_MAX, sendReport, TOO_MANY_REPORTS } from "../_shared/reports/reports.ts";

const FAILED = "Couldn't send the report. Try again.";

serveJson("consumer-report-send", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to send a report" });
  if (ctx instanceof Response) return ctx;
  const { admin, user, testGuest } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { category, note: raw } = bodyRes.body;
  if (category !== "credits_not_accepted" && category !== "feedback") {
    return json({ ok: false, code: "bad_request", error: "category must be credits_not_accepted or feedback" }, 400);
  }
  const note = typeof raw === "string" ? raw.trim() : "";
  if (category === "feedback" && !note) return json({ ok: false, code: "note_required", error: "Write your message first." }, 400);
  if (note.length > REPORT_NOTE_MAX) return json({ ok: false, code: "note", error: "Keep it under 1,000 characters." }, 400);

  let about = {};
  if (category === "credits_not_accepted") {
    const res = await creditsReportSubject(admin, user.id, bodyRes.body);
    if (!res.ok && res.code === "bad_request") {
      return json({ ok: false, code: "bad_request", error: "Send ticket_type (visit or voucher) and ticket_id, or place_id" }, 400);
    }
    if (!res.ok && res.code === "not_found") return json({ ok: false, code: "not_found", error: "Not found" }, 404);
    if (!res.ok) return failWithRequestId("consumer-report-send", FAILED, res.detail ?? res.code, { consumer_id: user.id });
    about = res.subject;
  }
  if (testGuest) return json({ ok: true });
  const sent = await sendReport(admin, { category, sender: "guest", consumer_id: user.id, note: note || null, ...about });
  if (sent.ok) return json({ ok: true });
  if (sent.code === "too_many_reports") return json(TOO_MANY_REPORTS, 429);
  return failWithRequestId("consumer-report-send", FAILED, sent.detail ?? sent.code, { consumer_id: user.id });
});

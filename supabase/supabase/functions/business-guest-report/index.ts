// Supabase Edge Function — business-guest-report
//
// MESITA-7148: a place reports one of its guests, from that guest's card on
// Customers. It lands on Admin › Reports; the guest is not told and nothing
// changes for them.
//
// Body:     { place_id: uuid, customer: the guest's key on Customers, note: string (1–1,000) }
// Response: { ok: true }
// Errors:   bad_request 400 · note_required 400 (empty or too long) ·
//   not_found 404 (the place is not yours, or no such guest of it) ·
//   viewer_only 403 · too_many_reports 429 (20 an hour per person) ·
//   500 with a request_id
// Auth:     the owner, an editor or Mesita staff.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isCustomerKey } from "../_shared/business/monitor.ts";
import { canEdit, requirePlaceAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { REPORT_NOTE_MAX, sendReport, TOO_MANY_REPORTS } from "../_shared/reports/reports.ts";

const FAILED = "Couldn't send the report. Try again.";

serveJson("business-guest-report", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, customer, note: raw } = bodyRes.body;
  if (!isUuid(placeId) || !isCustomerKey(customer)) {
    return json({ ok: false, code: "bad_request", error: "place_id and customer are required" }, 400);
  }
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canEdit(access.role)) return viewerRefused("Viewers can't report guests");
  const note = typeof raw === "string" ? raw.trim() : "";
  if (note.length < 1 || note.length > REPORT_NOTE_MAX) {
    return json({ ok: false, code: "note_required", error: "Say what happened, in up to 1,000 characters." }, 400);
  }

  const guest = await admin.rpc("place_customer_id", { p_place_id: placeId, p_customer: customer });
  if (guest.error) return failWithRequestId("business-guest-report", FAILED, `place_customer_id: ${guest.error.message}`, { place_id: placeId });
  if (!guest.data) return json({ ok: false, code: "not_found", error: "Guest not found" }, 404);
  const sent = await sendReport(admin, {
    category: "guest_reported_by_business", sender: "business", member_id: user.id, place_id: placeId, reported_id: guest.data as string, note,
  });
  if (sent.ok) return json({ ok: true });
  if (sent.code === "too_many_reports") return json(TOO_MANY_REPORTS, 429);
  return failWithRequestId("business-guest-report", FAILED, sent.detail ?? sent.code, { place_id: placeId });
});

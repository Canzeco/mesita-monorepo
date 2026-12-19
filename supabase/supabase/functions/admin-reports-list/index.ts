// Supabase Edge Function — admin-reports-list
//
// MESITA-7148: Admin › Reports. One page of what guests and places reported,
// newest first, open and answered alike (MESITA-7449), and how many are open in
// each category, counted from the rows on every read (admin_reports).
//
// Body:     { category?: place_closed | place_problem | credits_not_accepted | person_reported |
//               guest_reported_by_business | feedback | contact (default all),
//             status?: open | resolved (default both),
//             before?: { created_at, id } (the last answer's `next`),
//             limit?: 1–100 (default 50) }
// Response: { ok: true, counts: { [category]: open reports }, reports: [{ id,
//   category, status, created_at, reason, note, sender: guest | business | visitor,
//   guest, member_email, contact: { name, email } (a visitor's Contact message), place: { id, name }, reported, ticket_type, ticket_id,
//   resolved_at, resolved_by_email, resolution: closed | still_open,
//   resolution_note }], next }
//   `guest` (who sent it) and `reported` (who it is about):
//   { id, name, code, phone, deleted } or null.
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, readLimit, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { REPORT_CATEGORIES } from "../_shared/reports/reports.ts";

serveJson("admin-reports-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { category = null, status = null, before = null, limit } = bodyRes.body;
  const cursor = before as { created_at?: unknown; id?: unknown } | null;
  if (
    (category !== null && !(REPORT_CATEGORIES as readonly unknown[]).includes(category)) ||
    (status !== null && status !== "open" && status !== "resolved") ||
    (cursor !== null && (typeof cursor.created_at !== "string" || Number.isNaN(Date.parse(cursor.created_at)) || !isUuid(cursor.id)))
  ) {
    return json({ ok: false, code: "bad_request", error: "Unknown category, status or page" }, 400);
  }
  const { data, error } = await ctx.admin.rpc("admin_reports", {
    p_category: category, p_status: status, p_before: cursor, p_limit: readLimit(limit, 50, 100),
  });
  if (error) return json({ ok: false, error: `admin_reports: ${error.message}` }, 500);
  return json({ ok: true, ...(data as Record<string, unknown>) });
});

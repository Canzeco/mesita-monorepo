// Supabase Edge Function — admin-web-list-app-feedback
//
// MESITA-3029: guest feedback about the app itself (public.app_feedback,
// written by consumer-web-send-feedback), read-only, newest first: the note,
// when, and the guest (first name and member number). Activity › Feedback
// shows it beside the place reports.
//
// Body: {} (ignored)
// Response: { ok: true, capped, feedback: AdminAppFeedback[] }
//   AdminAppFeedback = { id, consumer_id, first_name, member_number, note,
//                        created_at }
//   capped is true only when more than ROW_CAP rows exist.
// Auth: caller's JWT email must be in public.super_admins.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listAppFeedback } from "../_shared/consumers/app-feedback-list.ts";

serveJson("admin-web-list-app-feedback", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listAppFeedback(ctx.admin);
});

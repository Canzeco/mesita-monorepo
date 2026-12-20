// Supabase Edge Function — business-join-request-decide
//
// MESITA-7447, MESITA-7554. Someone proved they work at a place that already
// has an owner and asked to join its team. Its owner (or Mesita staff) lets
// them in with a role, or turns them down; they can ask again after 30 days.
// The seat is on that place only: a team is one place's.
//
// Body: { request_id: uuid, action: "accept" | "decline", role?: "editor" | "viewer" }
//   role is required to accept.
// Response: { ok: true }; on accept the person is emailed.
//   400 bad_action | bad_role (or a bad id, no code) · 403 owner_only ·
//   404 not_found (no such request, already answered, ended, or no access) ·
//   500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { decideJoinRequest } from "../_shared/business/join-requests.ts";

serveJson("business-join-request-decide", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJson<Record<string, unknown>>(req);
  return body.ok ? await decideJoinRequest(ctx, body.body) : body.response;
});

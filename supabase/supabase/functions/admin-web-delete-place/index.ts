// Supabase Edge Function — admin-web-delete-place
//
// The admin console's "Delete" is a soft delete: it writes `places.state =
// 'archived'`, the terminal value admin-web-set-place-listed's own comment
// already reserved for this — "archived reads as terminal and is left to
// whatever eventually handles real deletion" (Pato, 2026-08-22). This is
// that door. Archived sits outside the listed set exactly like 'paused'
// does, so the place disappears from every guest surface the same way an
// unlist does; the difference is intent, not mechanism — paused is a
// toggle a re-list reverses, archived is not exposed to any un-delete
// action today.
//
// Body:     { placeId | projectId }
// Response: { ok: true, state: 'archived', place }
//           `place` is the same AdminPlace shape the sibling place-state
//           EFs return, so the console reconciles from one call.
// Auth:     caller's JWT email must be in public.super_admins.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  json,
  readJson,
  readPlaceIdAlias,
  serveJson,
} from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { archivePlace } from "../_shared/places/place-archive.ts";

type Body = { placeId?: unknown; projectId?: unknown };

serveJson("admin-web-delete-place", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  const placeId = readPlaceIdAlias(body);
  if (!placeId) return json({ ok: false, error: "placeId is required" }, 400);

  return archivePlace(admin, user, placeId);
});

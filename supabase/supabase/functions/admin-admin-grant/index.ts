// Supabase Edge Function — admin-admin-grant
//
// Adds an email to the super-admin allowlist (public.super_admins).
// Caller must already be a super-admin. Idempotent: re-granting an
// existing email refreshes its note rather than erroring. The email is
// the allowlist key (an auth account isn't required to exist yet — the
// user_id backfills on that person's first authed call, see
// _shared/core/auth.ts checkSuperAdmin).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { grantSuperAdmin } from "../_shared/core/auth-super-admin.ts";
import { nonBlank, optString } from "../_shared/core/input.ts";
import { recordAdminOperatorEvent } from "../_shared/places/admin-operator-events.ts";

type Body = { email?: unknown; note?: unknown };

// Pragmatic email shape check — the same lenient pattern used elsewhere.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

serveJson("admin-admin-grant", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;

  const email = (nonBlank(bodyRes.body.email) ?? "").toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return json({ ok: false, error: "A valid email is required" }, 400);
  }
  const note = optString(bodyRes.body.note, 280);

  const { data, error } = await grantSuperAdmin(admin, { email, note, added_by: user.id });
  if (error) {
    return failWithRequestId("admin-admin-grant", "Couldn't add the admin. Try again.", error, { step: "grant_failed" });
  }

  await recordAdminOperatorEvent(admin, {
    verb: "update",
    outcome: "succeeded",
    actorUserId: user.id,
    source: "admin-admin-grant",
    detail: { action: "admin_grant", kind: "admin_grant", email },
  });

  return json({ ok: true, admin: data });
});

// Supabase Edge Function — admin-admin-revoke
//
// Removes an email from the super-admin allowlist (public.super_admins).
// Caller must already be a super-admin. Two safety guards: a caller
// cannot revoke their own access (no self-lockout, enforced here), and the
// last remaining admin cannot be removed (no empty allowlist, enforced
// atomically by the security-definer public.admin_revoke_admin function so
// concurrent revokes can't race past it). Revoking an email that isn't on
// the list is a no-op success.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { nonBlank } from "../_shared/core/input.ts";
import { recordAdminOperatorEvent } from "../_shared/places/admin-operator-events.ts";

type Body = { email?: unknown };

// Pragmatic email shape check, the same lenient pattern admin-admin-grant uses.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

serveJson("admin-admin-revoke", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;

  const email = (nonBlank(bodyRes.body.email) ?? "").toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return json({ ok: false, error: "A valid email is required" }, 400);
  }

  // Guard: no self-lockout. (The "never empty the allowlist" guard lives in
  // the SQL function below so it's atomic under concurrent revokes.)
  if (email === user.emailLower) {
    return json(
      { ok: false, error: "You can't remove your own admin access." },
      400,
    );
  }

  // Atomic count-check + delete behind a transaction advisory lock.
  const { data, error } = await admin.rpc("admin_revoke_admin", {
    p_email: email,
  });
  if (error) {
    if ((error.message ?? "").includes("last_admin")) {
      return json(
        { ok: false, error: "Can't remove the last remaining admin." },
        400,
      );
    }
    return json({ ok: false, error: `revoke_failed: ${error.message}` }, 500);
  }

  const removed = typeof data === "number" ? data : 0;
  await recordAdminOperatorEvent(admin, {
    verb: "update",
    outcome: "succeeded",
    actorUserId: user.id,
    source: "admin-admin-revoke",
    detail: { action: "admin_revoke", kind: "admin_revoke", email, removed },
  });

  return json({ ok: true, removed });
});

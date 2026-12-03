// Supabase Edge Function — business-web-decide-verification
//
// MESITA-3103. Super-admin only. Approve or reject a pending "I run this
// place" request, or revoke a guest who runs a place. Approval writes the
// row and closes the request in one RPC (place_verification_approve). Every
// decision lands in admin_operator_events.
//
// Body: { request_id: uuid, decision: "approve" | "reject", note?: string }
//     | { manager_id: uuid, decision: "revoke", note?: string }
// Response: { ok: true }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessSuperAdmin } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { boundedText } from "../_shared/business/place-verification.ts";
import { decideVerification } from "../_shared/business/verification-decide.ts";

serveJson("business-web-decide-verification", async (req) => {
  const ctx = await requireBusinessSuperAdmin(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { request_id: requestId, manager_id: managerId, decision } = bodyRes.body;
  const note = boundedText(bodyRes.body.note, 500);
  if (note === undefined) return json({ ok: false, error: "The note is 500 characters at most" }, 400);

  if (decision === "revoke") {
    if (!isUuid(managerId)) return json({ ok: false, error: "manager_id is required" }, 400);
  } else {
    if (decision !== "approve" && decision !== "reject") {
      return json({ ok: false, error: "decision must be approve, reject or revoke" }, 400);
    }
    if (!isUuid(requestId)) return json({ ok: false, error: "request_id is required" }, 400);
  }

  return await decideVerification(admin, user, {
    decision: decision as "approve" | "reject" | "revoke",
    requestId: requestId as string,
    managerId: managerId as string,
    note,
  });
});

// Supabase Edge Function — business-verification-decide
//
// MESITA-3103. Super-admin only. Approve or reject a pending "I run this
// place" request, or revoke a guest who runs a place. One RPC decides and
// writes the admin_operator_events row, note included, in the same transaction
// (MESITA-6170): place_verification_request_decide for approve and reject,
// place_member_revoke for revoke (MESITA-7846).
//
// Body: { request_id: uuid, decision: "approve" | "reject", note?: string }
//     | { manager_id: uuid, decision: "revoke", successor_id?: uuid, note?: string }
// Response: { ok: true, role } on approve, with role null and
//   ask: "waiting" | "declined" | "limit" when the place already had an owner:
//   they are asked, and nobody joins by this (MESITA-7447), { ok: true, successor_id } on revoke (the editor promoted
//   when the owner was revoked; the oldest live editor unless successor_id
//   names one; open invites are revoked with an owner), { ok: true } on reject.
//   404 not found; 409 not_pending; 400 bad_successor; 400 (no code) for a
//   note over 500 characters, a bad decision or a missing/bad id.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessSuperAdmin } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { boundedText } from "../_shared/business/place-verification.ts";
import { decideVerification } from "../_shared/business/verification-decide.ts";

serveJson("business-verification-decide", async (req) => {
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
    const sid = bodyRes.body.successor_id;
    if (sid !== undefined && sid !== null && !isUuid(sid)) return json({ ok: false, error: "successor_id must be an id" }, 400);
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
    successorId: (bodyRes.body.successor_id as string | null | undefined) ?? null,
    note,
  });
});

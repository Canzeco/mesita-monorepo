// business-web-decide-verification's decision (MESITA-5448): revoke a manager,
// or approve / reject a pending request, and log it in admin_operator_events.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { rejectVerificationRequest, VERIFICATION_DAYS } from "./place-verification.ts";
import { revokeManagerByStaff } from "./place-managers.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";

const SOURCE = "business-web-decide-verification";

/** One checked decision by a super-admin. */
export async function decideVerification(
  admin: SupabaseClient,
  user: { id: string; emailLower: string | null },
  input: { decision: "approve" | "reject" | "revoke"; requestId: string; managerId: string; note: string | null },
): Promise<Response> {
  const { decision, requestId, managerId, note } = input;
  if (decision === "revoke") {
    const { data, error } = await revokeManagerByStaff(admin, managerId, user.emailLower, note);
    if (error) return json({ ok: false, error: error.message }, 500);
    if (!data) return json({ ok: false, error: "Not found or already revoked" }, 404);
    await recordAdminOperatorEvent(admin, {
      verb: "update", outcome: "succeeded", placeId: data.place_id, actorUserId: user.id, source: SOURCE,
      detail: { decision: "revoke", manager_id: managerId, consumer_id: data.consumer_id },
    });
    return json({ ok: true });
  }

  const { data: request, error: readErr } = await admin
    .from("place_verification_requests")
    .select("id, place_id, consumer_id, status")
    .eq("id", requestId)
    .maybeSingle();
  if (readErr) return json({ ok: false, error: readErr.message }, 500);
  if (!request || request.status !== "pending") {
    return json({ ok: false, code: "not_pending", error: "This request was already decided" }, 409);
  }

  if (decision === "approve") {
    const { data, error } = await admin.rpc("place_verification_approve", {
      p_place_id: request.place_id,
      p_consumer_id: request.consumer_id,
      p_method: "review",
      p_days: VERIFICATION_DAYS,
      p_request_id: request.id,
      p_reviewer: user.emailLower,
      p_note: note,
    });
    if (error) return json({ ok: false, error: error.message }, 500);
    if (!data) return json({ ok: false, code: "not_pending", error: "This request was already decided" }, 409);
  } else {
    const { data, error } = await rejectVerificationRequest(admin, request.id, user.emailLower, note);
    if (error) return json({ ok: false, error: error.message }, 500);
    if (!data) return json({ ok: false, code: "not_pending", error: "This request was already decided" }, 409);
  }

  await recordAdminOperatorEvent(admin, {
    verb: "update", outcome: "succeeded", placeId: request.place_id, actorUserId: user.id, source: SOURCE,
    detail: { decision, request_id: request.id, consumer_id: request.consumer_id },
  });
  return json({ ok: true });
}

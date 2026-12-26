// The one writer of place_members (MESITA-5448): every insert, update and
// delete on the table from an Edge Function goes through here. Reads stay
// with their callers, except the seat read the two team doors share
// (readLiveSeat); approval and handover write it inside their RPCs.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** A super-admin's approve, reject or revoke (business-verification-decide):
 *  one RPC under the place's verification lock that also writes the audit row
 *  (MESITA-6170). Which RPC follows the decision (MESITA-7846): a revoke is
 *  place_member_revoke, which reads the seat and never the request; approve
 *  and reject are place_verification_request_decide, which reads the request
 *  and never the seat. Revoking an owner promotes `successorId`, or the oldest
 *  live editor (else viewer), and revokes the place's open invites. Answers
 *  jsonb {ok, code, ...}. */
export async function decideVerificationRpc(
  admin: SupabaseClient,
  a: {
    decision: "approve" | "reject" | "revoke";
    requestId: string | null;
    managerId: string | null;
    successorId: string | null;
    reviewer: string | null;
    note: string | null;
    actorUserId: string;
  },
) {
  if (a.decision === "revoke") {
    return await admin.rpc("place_member_revoke", {
      p_manager_id: a.managerId,
      p_successor_id: a.successorId,
      p_reviewer: a.reviewer,
      p_note: a.note,
      p_actor: a.actorUserId,
    });
  }
  return await admin.rpc("place_verification_request_decide", {
    p_decision: a.decision,
    p_request_id: a.requestId,
    p_reviewer: a.reviewer,
    p_note: a.note,
    p_actor: a.actorUserId,
  });
}

/** The live seat a team door is about to change (business-member-remove,
 *  business-member-role-set, MESITA-7867): its id and role, by seat id, in
 *  this place, not revoked. The query only: each door keeps its own refusals. */
export async function readLiveSeat(admin: SupabaseClient, managerId: string, placeId: string) {
  return await admin.from("place_members").select("id, role").eq("id", managerId).eq("place_id", placeId)
    .is("revoked_at", null).maybeSingle();
}

/** The owner (or staff) removes an editor or a viewer (business-member-remove).
 *  Only a live non-owner seat of this place is touched: a member made owner in
 *  the meantime (business-owner-transfer) is not one, so no row comes
 *  back and the caller answers 409. */
export async function revokeMember(admin: SupabaseClient, managerId: string, placeId: string, revokedBy: string, now: string) {
  return await admin.from("place_members")
    .update({ revoked_at: now, revoked_by: revokedBy, updated_at: now })
    .eq("id", managerId)
    .eq("place_id", placeId)
    .in("role", ["editor", "viewer"])
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
}

/** The owner (or staff) makes a member an editor or a viewer
 *  (business-member-role-set, MESITA-6944). Only a live non-owner seat is
 *  touched, so the owner's row never changes here and a member handed the
 *  place in the meantime answers no row (the caller's 409). */
export async function setMemberRole(admin: SupabaseClient, managerId: string, placeId: string, role: "editor" | "viewer", now: string) {
  return await admin.from("place_members")
    .update({ role, updated_at: now })
    .eq("id", managerId)
    .eq("place_id", placeId)
    .in("role", ["editor", "viewer"])
    .is("revoked_at", null)
    .select("id, role")
    .maybeSingle();
}

/** A member's own phone notification switches (MESITA-6552,
 *  business-notifications-set): the whole blob, already merged with what was
 *  stored, on the caller's live seat only. No row back: the seat is gone. */
export async function saveMemberNotify(
  admin: SupabaseClient,
  placeId: string,
  consumerId: string,
  notify: Record<string, boolean>,
) {
  return await admin
    .from("place_members")
    .update({ notify, updated_at: new Date().toISOString() })
    .eq("place_id", placeId)
    .eq("consumer_id", consumerId)
    .is("revoked_at", null)
    .select("notify")
    .maybeSingle();
}

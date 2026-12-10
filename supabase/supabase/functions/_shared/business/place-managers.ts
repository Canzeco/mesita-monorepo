// The one writer of place_members (MESITA-5448): every insert, update and
// delete on the table from an Edge Function goes through here. Reads stay
// with their callers; approval and handover write it inside their RPCs.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** A super-admin's approve, reject or revoke (business-verification-decide):
 *  one RPC under the place's verification lock that also writes the audit row
 *  (MESITA-6170). Revoking an owner promotes `successorId`, or the oldest live
 *  editor, and revokes the place's open invites. Answers jsonb {ok, code, ...}. */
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
    days: number;
  },
) {
  return await admin.rpc("place_verification_decide", {
    p_decision: a.decision,
    p_request_id: a.requestId,
    p_manager_id: a.managerId,
    p_successor_id: a.successorId,
    p_reviewer: a.reviewer,
    p_note: a.note,
    p_actor: a.actorUserId,
    p_days: a.days,
  });
}

/** The owner (or staff) removes an editor (business-member-remove). Only a
 *  live editor of this place is touched: an editor made owner in the meantime
 *  (business-owner-transfer) is no longer one, so no row comes back and the
 *  caller answers 409. */
export async function revokeMember(admin: SupabaseClient, managerId: string, placeId: string, revokedBy: string, now: string) {
  return await admin.from("place_members")
    .update({ revoked_at: now, revoked_by: revokedBy, updated_at: now })
    .eq("id", managerId)
    .eq("place_id", placeId)
    .eq("role", "editor")
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
}

/** Every live member of one place, revoked at once (MESITA-6184): a deleted
 *  place keeps no owner and no editor. */
export async function revokePlaceMembers(admin: SupabaseClient, placeId: string, revokedBy: string, now: string) {
  return await admin
    .from("place_members")
    .update({ revoked_at: now, revoked_by: revokedBy, updated_at: now })
    .eq("place_id", placeId)
    .is("revoked_at", null);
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

// The one writer of place_members (MESITA-5448): every insert, update and
// delete on the table from an Edge Function goes through here. Reads stay
// with their callers; approval and handover write it inside their RPCs.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Super-admin revoke (business-verification-decide): the live row, with the reviewer.
 *  The member's approval note stays unless the reviewer wrote a new one. */
export async function revokeManagerByStaff(admin: SupabaseClient, managerId: string, revokedBy: string | null, note: string | null) {
  return await admin
    .from("place_members")
    .update({ revoked_at: new Date().toISOString(), revoked_by: revokedBy, ...(note ? { note } : {}), updated_at: new Date().toISOString() })
    .eq("id", managerId)
    .is("revoked_at", null)
    .select("place_id, consumer_id")
    .maybeSingle();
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

// The one writer of place_managers (MESITA-5448): every insert, update and
// delete on the table from an Edge Function goes through here. Reads stay
// with their callers; approval and handover write it inside their RPCs.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Super-admin revoke (business-web-decide-verification): the live row, with the reviewer and note. */
export async function revokeManagerByStaff(admin: SupabaseClient, managerId: string, revokedBy: string | null, note: string | null) {
  return await admin
    .from("place_managers")
    .update({ revoked_at: new Date().toISOString(), revoked_by: revokedBy, note, updated_at: new Date().toISOString() })
    .eq("id", managerId)
    .is("revoked_at", null)
    .select("place_id, consumer_id")
    .maybeSingle();
}

/** The caller leaves a place (business-web-leave-place): their own live row, revoked by "self". */
export async function revokeOwnManager(admin: SupabaseClient, placeId: string, consumerId: string) {
  return await admin
    .from("place_managers")
    .update({ revoked_at: new Date().toISOString(), revoked_by: "self", updated_at: new Date().toISOString() })
    .eq("place_id", placeId)
    .eq("consumer_id", consumerId)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
}

/** The owner (or staff) removes an editor (business-web-remove-member). */
export async function revokeMember(admin: SupabaseClient, managerId: string, revokedBy: string, now: string) {
  return await admin.from("place_managers")
    .update({ revoked_at: now, revoked_by: revokedBy, updated_at: now })
    .eq("id", managerId);
}

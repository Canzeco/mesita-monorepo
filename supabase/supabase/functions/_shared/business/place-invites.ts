// The one writer of place_invites (MESITA-5448): every insert, update and
// delete on the table from an Edge Function goes through here. Acceptance
// writes it inside the place_invite_accept RPC.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** A new invite (business-web-invite-editor); 23505 when the email is already invited. */
export async function insertInvite(admin: SupabaseClient, row: { place_id: string; email: string; invited_by: string | null }) {
  return await admin
    .from("place_invites")
    .insert(row)
    .select("id, email, created_at")
    .single();
}

/** Cancels an open invite (business-web-remove-member): not accepted, not already revoked. */
export async function revokeInvite(admin: SupabaseClient, inviteId: string, placeId: string, now: string) {
  return await admin.from("place_invites").update({ revoked_at: now })
    .eq("id", inviteId).eq("place_id", placeId).is("accepted_at", null).is("revoked_at", null).select("id").maybeSingle();
}

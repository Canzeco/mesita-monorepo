// The one writer of place_invites (MESITA-5448): every insert, update and
// delete on the table from an Edge Function goes through here. Acceptance
// writes it inside the place_invite_accept RPC.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** How long an invite stays open (MESITA-6171); place_invite_accept holds the same 14 days. */
export const INVITE_DAYS = 14;

/** A new invite (business-editor-invite) for an editor or a viewer
 *  (MESITA-6944); 23505 when the email is already invited. */
export async function insertInvite(
  admin: SupabaseClient,
  row: { place_id: string; email: string; invited_by: string | null; role: "editor" | "viewer" },
) {
  // An invite past INVITE_DAYS is hidden everywhere but still holds the
  // one-open-invite-per-email index; revoke it so the owner can invite again.
  const cutoff = new Date(Date.now() - INVITE_DAYS * 86_400_000).toISOString();
  await admin.from("place_invites").update({ revoked_at: new Date().toISOString() })
    .eq("place_id", row.place_id).eq("email", row.email)
    .is("accepted_at", null).is("revoked_at", null).lte("created_at", cutoff);
  return await admin
    .from("place_invites")
    .insert(row)
    .select("id, email, role, created_at")
    .single();
}

/** Cancels an open invite (business-member-remove): not accepted, not already revoked. */
export async function revokeInvite(admin: SupabaseClient, inviteId: string, placeId: string, now: string) {
  return await admin.from("place_invites").update({ revoked_at: now })
    .eq("id", inviteId).eq("place_id", placeId).is("accepted_at", null).is("revoked_at", null).select("id").maybeSingle();
}


/** Resend (MESITA-6944): ends this place's open invite to `email` so a new one,
 *  with a new 14 days and a new email, can take its place. */
export async function revokeOpenInviteTo(admin: SupabaseClient, placeId: string, email: string, now: string) {
  return await admin.from("place_invites").update({ revoked_at: now })
    .eq("place_id", placeId).eq("email", email).is("accepted_at", null).is("revoked_at", null);
}

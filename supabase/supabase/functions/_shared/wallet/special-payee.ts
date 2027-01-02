// An advance paid to another owner (MESITA-7767, MESITA-7792): the one rule
// for "whose advance is this".
//
// THE RULE. An advance that is not closed and was paid to anyone but the
// place's owner now is another owner's. What is still open of it is its face
// less what it sold, and the face is twice what was paid by default, so no
// figure that open face can be worked out from leaves the server: not the
// capacity in use on Business › Payments (payments-capital.ts capitalUseFrom).
//
// IT FAILS CLOSED. A place with no owner, an owner that could not be read
// and an advance with no payee all read as another owner's. A closed advance
// hides nothing.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Whether one advance is another owner's: not closed, and paid to anyone
 *  but `ownerId`, the place's owner now (null: none, or unread). Pure. */
export function paidToAnotherOwner(advance: { status?: unknown; payee_owner_id?: unknown }, ownerId: string | null): boolean {
  return String(advance.status) !== "closed" && (ownerId === null || advance.payee_owner_id !== ownerId);
}

/** The place's owner now, or null when it has none. Throws when unread. */
export async function readPlaceOwnerId(admin: SupabaseClient, placeId: string): Promise<string | null> {
  const { data, error } = await admin.from("place_members").select("consumer_id").eq("place_id", placeId).eq("role", "owner").is("revoked_at", null).maybeSingle();
  if (error) throw new Error(`place_members: ${error.message}`);
  return (data as { consumer_id: string } | null)?.consumer_id ?? null;
}

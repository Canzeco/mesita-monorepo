// An advance paid to another owner (MESITA-7767, MESITA-7792, MESITA-7793):
// the one rule for "whose advance is this", and its read for a guest's list.
//
// THE RULE. An advance that is not closed and was paid to anyone but the
// place's owner now is another owner's. What it may still sell is its face
// less what it sold, and the face is twice what was paid by default, so no
// figure that open face can be worked out from leaves the server: not the
// capacity in use on Business › Payments (payments-special.ts specialUseFrom)
// and not the count of vouchers left, to the place or to a guest
// (vouchers.ts specialOfferFrom). A count times a voucher's credit is that
// open face to within one voucher.
//
// IT FAILS CLOSED. A place with no owner, an owner that could not be read
// and an advance with no payee all read as another owner's; a read that
// fails hides the count. A closed advance sells nothing and hides nothing.
//
// Selling is decided in SQL and is untouched: on sale, sold out and the one
// unit a guest may buy are answered from the true count.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";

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

/** Whether a place has an advance that is another owner's, in one Stripe
 *  mode. A place with no open advance has none, whoever owns it. Never
 *  throws: a failed read is logged and answers true, so the count is hidden
 *  rather than leaked. */
export async function readFormerOwnerAdvance(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<boolean> {
  try {
    const [advances, ownerId] = await Promise.all([
      Promise.resolve(admin.from("special_advances").select("status, payee_owner_id").eq("place_id", placeId).eq("livemode", livemode))
        .then(({ data, error }) => {
          if (error) throw new Error(`special_advances: ${error.message}`);
          return (data ?? []) as Array<{ status: string; payee_owner_id: string | null }>;
        }),
      readPlaceOwnerId(admin, placeId),
    ]);
    return advances.some((a) => paidToAnotherOwner(a, ownerId));
  } catch (err) {
    console.error("[special] former_owner_read", JSON.stringify({ place_id: placeId, error: errorMessage(err) }));
    return true;
  }
}

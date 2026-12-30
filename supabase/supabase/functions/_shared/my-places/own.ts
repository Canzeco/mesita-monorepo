// A guest's own places (MESITA-8062): the callers of guest_own_places, the
// one rule Mesita's Wallet shows places by. The rule and its reasons are the
// migration's; nothing here decides one.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type OwnPlace = {
  place_id: string;
  /** Why it is theirs: credits · paid_bill · open_bill · purchase_open · bid_open · refund_owed · visits_card · card_owed · added · reservation_coming. */
  reasons: string[];
  /** Why it cannot be removed, or null when it can. */
  kept: string | null;
  last_used_at: string;
};

/** Every own place, last used first; or one place. Throws on a failed read. */
export async function readOwnPlaces(admin: Pick<SupabaseClient, "rpc">, consumerId: string, livemode: boolean, placeId?: string): Promise<OwnPlace[]> {
  const { data, error } = await admin.rpc("guest_own_places", { p_consumer_id: consumerId, p_livemode: livemode, ...(placeId ? { p_place_id: placeId } : {}) });
  if (error) throw new Error(`guest_own_places: ${error.message}`);
  if (!Array.isArray(data)) throw new Error("guest_own_places: no answer");
  return data as OwnPlace[];
}

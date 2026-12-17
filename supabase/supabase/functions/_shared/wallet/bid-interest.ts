// WHO WANTS BIDS (MESITA-7224): bids are off at launch, and the phone's Coming
// soon page has "Tell me when it's ready". One row per guest in bid_interest,
// this module its one writer. Never behind the `bids` flag: it exists for the
// time the flag is off.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";

const TABLE = "bid_interest";

/** consumer-bid-interest-get's body: whether this guest already asked. */
export async function readBidInterest(admin: SupabaseClient, consumerId: string): Promise<Response> {
  const { data, error } = await admin.from(TABLE).select("consumer_id").eq("consumer_id", consumerId).maybeSingle();
  if (error) throw new Error(`bid_interest read: ${error.message}`);
  return json({ ok: true, saved: data !== null });
}

/** consumer-bid-interest-save's body: a second press keeps the first row. */
export async function saveBidInterest(admin: SupabaseClient, consumerId: string): Promise<Response> {
  const { error } = await admin
    .from(TABLE)
    .upsert({ consumer_id: consumerId }, { onConflict: "consumer_id", ignoreDuplicates: true });
  if (error) throw new Error(`bid_interest save: ${error.message}`);
  return json({ ok: true, saved: true });
}

// What joining Rewards reads of the guest (MESITA-7703). It only reads, and an
// error is thrown, never read as "no one". Names are consumers/guest-names.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** The two facts joining needs; null for no such guest or a closed account. */
export async function readJoinProfile(admin: SupabaseClient, consumerId: string): Promise<{ first_name?: unknown; birth_year?: unknown } | null> {
  const { data, error } = await admin.from("consumers").select("first_name, birth_year").eq("id", consumerId).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(`reward_profile_read: ${error.message}`);
  return data as { first_name?: unknown; birth_year?: unknown } | null;
}

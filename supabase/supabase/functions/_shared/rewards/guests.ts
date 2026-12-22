// Rewards' reads of the guest (MESITA-7703): the only place Rewards touches
// `consumers`, and it only reads. A first name for the staff's screen, a
// first name and one initial for the owner's member list, and the two facts
// joining needs. Every read's error is thrown, never read as "no one".

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type GuestName = { first_name: string | null; last_name: string | null };

export async function readGuestNames(admin: SupabaseClient, ids: string[]): Promise<Map<string, GuestName>> {
  const out = new Map<string, GuestName>();
  if (!ids.length) return out;
  const { data, error } = await admin.from("consumers").select("id, first_name, last_name").in("id", ids);
  if (error) throw new Error(`reward_guest_names_read: ${error.message}`);
  for (const p of (data ?? []) as ({ id: string } & Partial<GuestName>)[]) {
    out.set(p.id, { first_name: p.first_name?.trim() || null, last_name: p.last_name?.trim() || null });
  }
  return out;
}

export async function readGuestFirstName(admin: SupabaseClient, id: string): Promise<string | null> {
  return (await readGuestNames(admin, [id])).get(id)?.first_name ?? null;
}

/** The two facts joining needs; null for no such guest or a closed account. */
export async function readJoinProfile(admin: SupabaseClient, consumerId: string): Promise<{ first_name?: unknown; birth_year?: unknown } | null> {
  const { data, error } = await admin.from("consumers").select("first_name, birth_year").eq("id", consumerId).is("deleted_at", null).maybeSingle();
  if (error) throw new Error(`reward_profile_read: ${error.message}`);
  return data as { first_name?: unknown; birth_year?: unknown } | null;
}

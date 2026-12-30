// A guest's name as a place may read it: the first name, or the first name and
// one initial. Read-only; a read's error is thrown, never read as "no one".

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type GuestName = { first_name: string | null; last_name: string | null };

export async function readGuestNames(admin: SupabaseClient, ids: string[]): Promise<Map<string, GuestName>> {
  const out = new Map<string, GuestName>();
  if (!ids.length) return out;
  const { data, error } = await admin.from("consumers").select("id, first_name, last_name").in("id", ids);
  if (error) throw new Error(`guest_names_read: ${error.message}`);
  for (const p of (data ?? []) as ({ id: string } & Partial<GuestName>)[]) {
    out.set(p.id, { first_name: p.first_name?.trim() || null, last_name: p.last_name?.trim() || null });
  }
  return out;
}

export async function readGuestFirstName(admin: SupabaseClient, id: string): Promise<string | null> {
  return (await readGuestNames(admin, [id])).get(id)?.first_name ?? null;
}

/** "Ana G.": a first name and one initial, as much as a card list needs. Pure. */
export function memberName(first: unknown, last: unknown): string | null {
  const f = typeof first === "string" ? first.trim() : "";
  const l = typeof last === "string" ? last.trim() : "";
  if (!f) return null;
  return l ? `${f} ${[...l][0].toUpperCase()}.` : f;
}

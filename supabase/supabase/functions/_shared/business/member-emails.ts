// A team screen names people by their Google email (MESITA-7443, out of
// business-team-get).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Google emails come from auth: consumers rows carry none. Throws on a failed lookup. */
export async function memberEmails(admin: SupabaseClient, ids: string[]): Promise<Map<string, string | null>> {
  const unique = [...new Set(ids)];
  const found = await Promise.all(unique.map((id) => admin.auth.admin.getUserById(id)));
  return new Map(found.map((u, i) => {
    if (u.error) throw new Error(`member_email: ${u.error.message}`);
    return [unique[i], u.data.user?.email ?? null];
  }));
}

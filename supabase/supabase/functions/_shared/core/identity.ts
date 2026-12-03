// Who the caller is, for admin-web-get-identity and business-web-get-identity
// (MESITA-5448): their email and whether it is on public.super_admins.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "./auth.ts";
import { checkSuperAdmin } from "./auth-super-admin.ts";

export async function callerIdentity(
  admin: SupabaseClient,
  user: AuthedUser,
): Promise<{ email: AuthedUser["email"]; isSuperAdmin: boolean }> {
  const isSuperAdmin = await checkSuperAdmin(admin, user);
  return { email: user.email, isSuperAdmin };
}

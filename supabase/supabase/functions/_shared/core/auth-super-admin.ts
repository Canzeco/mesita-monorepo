// The super-admin guard shared by the admin Edge Functions. Extracted from
// auth.ts so env/user/client helpers stay separate from "is this caller an
// operator?".
//
// Re-exported from auth.ts so callers import it from there.
//
// The one writer of public.super_admins (MESITA-5448): the grant upsert
// (admin-admin-grant) and the user_id backfill below both live here.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "./auth.ts";
import { json } from "./http.ts";

// The allowlist is keyed by email, its PK: admin-admin-grant writes an
// email and nothing else identifies an operator. A session without one (a
// phone-only consumer) can never be on it, so it costs no lookup.
export async function checkSuperAdmin(
  admin: SupabaseClient,
  user: AuthedUser,
): Promise<boolean> {
  if (!user.emailLower) return false;

  type SaRow = { email: string; user_id: string | null };
  const { data } = await admin
    .from("super_admins")
    .select("email, user_id")
    .eq("email", user.emailLower)
    .maybeSingle();
  const saRow = (data as SaRow | null) ?? null;
  if (!saRow) return false;

  if (saRow.user_id == null) {
    // admin_reset_database spares operators by this uuid, so write it on the
    // first call. Awaited (MESITA-5481): a query builder sends nothing until
    // awaited, so the old `void` never ran. A failure only logs; the caller
    // is still an operator by email.
    const { error } = await backfillSuperAdminUserId(admin, saRow.email, user.id);
    if (error) console.error("super_admins user_id backfill failed", error.message);
  }
  return true;
}

/** Fill super_admins.user_id once, targeting the row by its email PK. */
function backfillSuperAdminUserId(admin: SupabaseClient, email: string, userId: string) {
  return admin
    .from("super_admins")
    .update({ user_id: userId })
    .eq("email", email)
    .is("user_id", null);
}

/** Add (or refresh the note of) an email on the allowlist; the email is the key. */
export async function grantSuperAdmin(
  admin: SupabaseClient,
  row: { email: string; note: string | null; added_by: string },
) {
  return await admin
    .from("super_admins")
    .upsert(row, { onConflict: "email" })
    .select("email, note, created_at, added_by")
    .single();
}

// 403s unless the caller is in `public.super_admins`. The 401 for "no
// identity on session" stays explicit because every admin EF wants to
// distinguish "I don't know who you are" from "I know but you can't". A
// phone-only session is someone we know, so it gets the 403.
export async function requireSuperAdmin(
  admin: SupabaseClient,
  user: AuthedUser,
  errorMessage = "Not a super-admin",
): Promise<{ ok: true } | { ok: false; response: Response }> {
  if (!user.emailLower && !user.phone) {
    return {
      ok: false,
      response: json({ ok: false, error: "No identity on session" }, 401),
    };
  }
  const ok = await checkSuperAdmin(admin, user);
  if (!ok) {
    return {
      ok: false,
      response: json({ ok: false, error: errorMessage }, 403),
    };
  }
  return { ok: true };
}

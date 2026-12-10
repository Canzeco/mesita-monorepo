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

/** A Google sign-in with an email, read from the session's app_metadata:
 *  an email-code or password account that never linked Google is refused.
 *  Only a first check: the Business door uses `isBusinessGoogleAccount` and
 *  the admin door `isGoogleOnlyAccount`, both stricter. Pure. */
export function isGoogleAccount(user: Pick<AuthedUser, "emailLower" | "raw">): boolean {
  if (!user.emailLower) return false;
  const meta = (user.raw?.app_metadata ?? {}) as { provider?: unknown; providers?: unknown };
  const providers = Array.isArray(meta.providers) ? meta.providers : [];
  return meta.provider === "google" || providers.includes("google");
}

/** The Business door's test (MESITA-6592): a Google account whose Google
 *  identity is the account's own email, and with no password identity.
 *  Reads `identities`, which only the Auth server's user carries (a fresh
 *  read), never the token's claims; no identities list refuses.
 *
 *  Refused: an `email` identity (an attacker signs up with a password for
 *  the owner's address, then links their own Google account, or waits for
 *  the owner's Google sign-in to auto-link), and an account whose every
 *  Google identity carries another email. A `phone` identity stays allowed:
 *  phone guests link Google (MESITA-6343), and that is not this attack.
 *  Pure. */
export function isBusinessGoogleAccount(user: Pick<AuthedUser, "emailLower" | "raw">): boolean {
  if (!isGoogleAccount(user)) return false;
  const meta = (user.raw?.app_metadata ?? {}) as { providers?: unknown };
  if (Array.isArray(meta.providers) && meta.providers.includes("email")) return false;
  const identities = (user.raw as { identities?: unknown } | undefined)?.identities;
  if (!Array.isArray(identities) || identities.length === 0) return false;
  type Identity = { provider?: unknown; identity_data?: { email?: unknown } | null };
  const list = identities as Identity[];
  if (list.some((i) => i?.provider === "email")) return false;
  return list.some((i) => {
    const email = i?.identity_data?.email;
    return i?.provider === "google" && typeof email === "string" && email.trim().toLowerCase() === user.emailLower;
  });
}

/** An account whose every identity is Google: the operator test. The
 *  providers list names every identity linked to the user, not how this
 *  session signed in, so an account that also holds an email/password or
 *  phone identity could reach the same user.id without Google; it is
 *  refused. Pure. */
export function isGoogleOnlyAccount(user: Pick<AuthedUser, "emailLower" | "raw">): boolean {
  if (!user.emailLower) return false;
  const meta = (user.raw?.app_metadata ?? {}) as { provider?: unknown; providers?: unknown };
  const providers = Array.isArray(meta.providers) ? meta.providers : [];
  if (providers.length === 0 || !providers.every((p) => p === "google")) return false;
  return meta.provider === undefined || meta.provider === "google";
}

// An operator is a Google account whose auth user IS the row's user_id
// (MESITA-5967). The email only finds the row, its PK: admin-admin-grant
// writes an email and nothing else. A row is bound to the first Google
// account that signs in with that email, and from then on only that user
// passes: another auth user who comes to hold the email (an email-code
// sign-up, a re-created account) is refused. An account holding any
// identity besides Google (a phone-only consumer, an email-code account, a
// password sign-up later auto-linked to Google) costs no lookup and is
// refused: the bound user could otherwise be reached by its other door.
export async function checkSuperAdmin(
  admin: SupabaseClient,
  user: AuthedUser,
): Promise<boolean> {
  if (!isGoogleOnlyAccount(user)) return false;

  type SaRow = { email: string; user_id: string | null };
  const { data, error: readError } = await admin
    .from("super_admins")
    .select("email, user_id")
    .eq("email", user.emailLower)
    .maybeSingle();
  // A failed read is a fault, not "not an admin": it throws, so the caller
  // answers 500 and placeAccess never reads it as non-staff.
  if (readError) throw new Error(`super_admins: ${readError.message}`);
  const saRow = (data as SaRow | null) ?? null;
  if (!saRow) return false;

  if (saRow.user_id == null) {
    // The first Google sign-in binds the row (admin_reset_database also
    // spares operators by this uuid). Awaited (MESITA-5481): a query builder
    // sends nothing until awaited. Only an unbound row is written, and a
    // bind that fails refuses this call: the next one tries again.
    const { error } = await backfillSuperAdminUserId(admin, saRow.email, user.id);
    if (error) {
      console.error("super_admins user_id backfill failed", error.message);
      return false;
    }
    return true;
  }
  return saRow.user_id === user.id;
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

// 403s unless checkSuperAdmin passes (a Google account bound to its
// `public.super_admins` row). The 401 for "no identity on session" stays
// explicit because every admin EF wants to distinguish "I don't know who you
// are" from "I know but you can't". A phone-only or email-code session is
// someone we know, so it gets the 403. A failed super_admins read is a 500.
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
  let ok: boolean;
  try {
    ok = await checkSuperAdmin(admin, user);
  } catch (err) {
    console.error("super_admins read failed", err instanceof Error ? err.message : err);
    return { ok: false, response: json({ ok: false, error: "Access check failed" }, 500) };
  }
  if (!ok) {
    return {
      ok: false,
      response: json({ ok: false, error: errorMessage }, 403),
    };
  }
  return { ok: true };
}

import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";
import { efInvoke } from "@/lib/supabase-ef";

// Who is signed in, once per request (MESITA-7471): the console layout and
// the Account page both ask, one getUser happens. The name and photo are
// Business's own (MESITA-7576, Pato 2026-12-20: "the only thing shared must be
// the auth token and nothing else"), read by business-me-get beside getUser,
// never the guest app's. Until one is set, Google's name and picture from the
// sign-in stand in; a failed read falls back to them too.
type Face = { first_name?: string | null; last_name?: string | null; avatar_url?: string | null };

export const getPersonCached = cache(async () => {
  const supabase = await createServerSupabase();
  const [{ data: { user } }, profile] = await Promise.all([
    supabase.auth.getUser(),
    efInvoke<{ profile?: Face }>("business-me-get", {}),
  ]);
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const text = (k: string) => {
    const v = meta[k];
    return typeof v === "string" && v ? v : null;
  };
  const c = profile.ok ? (profile.data.profile ?? {}) : {};
  const firstName = c.first_name?.trim() || null;
  const lastName = c.last_name?.trim() || null;
  const own = [firstName, lastName].filter(Boolean).join(" ") || null;
  return {
    id: user.id,
    name: own ?? text("full_name") ?? text("name"),
    email: user.email ?? null,
    photo: c.avatar_url || text("avatar_url") || text("picture"),
    firstName,
    lastName,
  };
});

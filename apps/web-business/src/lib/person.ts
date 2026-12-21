import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";
import { efInvoke } from "@/lib/supabase-ef";

// Who is signed in, once per request (MESITA-7471): the console layout and
// the Account page both ask, one getUser happens. Since MESITA-7562 (Pato,
// 2026-12-20: "guests must be able to change profile photo") the name and
// photo are the account's own, the ones the guest app shows
// (business-me-get, the guest app's own read), read beside getUser; Google's name stands in until
// one is set, and a failed read only loses the photo.
type Consumer = { first_name?: string | null; last_name?: string | null; avatar_url?: string | null };

export const getPersonCached = cache(async () => {
  const supabase = await createServerSupabase();
  const [{ data: { user } }, profile] = await Promise.all([
    supabase.auth.getUser(),
    efInvoke<{ consumer?: Consumer }>("business-me-get", {}),
  ]);
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const text = (k: string) => {
    const v = meta[k];
    return typeof v === "string" && v ? v : null;
  };
  const c = profile.ok ? (profile.data.consumer ?? {}) : {};
  const firstName = c.first_name?.trim() || null;
  const lastName = c.last_name?.trim() || null;
  const own = [firstName, lastName].filter(Boolean).join(" ") || null;
  return {
    id: user.id,
    name: own ?? text("full_name") ?? text("name"),
    email: user.email ?? null,
    photo: c.avatar_url || null,
    firstName,
    lastName,
  };
});

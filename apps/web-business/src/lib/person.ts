import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";

// Who is signed in, once per request (MESITA-7471): the console layout and
// the Account page both ask, one getUser happens. Google's name and the
// email, never the photo (Pato, 2026-12-18, MESITA-7453).
export const getPersonCached = cache(async () => {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const text = (k: string) => {
    const v = meta[k];
    return typeof v === "string" && v ? v : null;
  };
  return { name: text("full_name") ?? text("name"), email: user.email ?? null };
});

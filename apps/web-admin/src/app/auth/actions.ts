"use server";

import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";

// Sign-out server action wired to the Sidebar's "Sign out" button.
// Clears this browser's Supabase session cookie and bounces back to /.
// scope "local" ends only this session: the default (global) would revoke
// every refresh token of the account, signing the same user out of the
// consumer and business apps on every device (as web-consumer and
// mobile-consumer already do).
export async function authSignOut() {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/");
}

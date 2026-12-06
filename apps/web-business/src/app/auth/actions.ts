"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { NEXT_COOKIE } from "@/lib/safe-next";

// Sign-out server action (Settings and the rail). Ends the session in this
// browser only (scope "local", MESITA-6035, as the consumer app's MESITA-3808):
// the same Google account stays signed in on other devices and in the
// consumer and admin apps. The parked deep link (mb_next) goes with it.
export async function authSignOut() {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete({ name: NEXT_COOKIE, path: "/" });
  redirect("/");
}

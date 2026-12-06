"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createServerSupabase } from "@/lib/supabase/server";

// A guest signs in with a phone code (PhoneOtpForm, client-side through the
// browser Supabase client) or with Apple or Google (OAuthSignInButton, which
// returns through /auth/callback). Neither needs a server action, so the
// only one here is signing out (clears the SSR cookie), from SignOutButton.
//
// SignOutButton renders <form action={authSignOut.bind(null, redirectTo)}>
// (Settings passes "/", which the proxy turns into Home for a signed-out
// guest while anonymous browsing is on;
// onboarding passes /sign), so React passes the FormData as the trailing
// arg — accepted only to match the form-action signature, never read.
export async function authSignOut(redirectTo: string, _formData: FormData) {
  const supabase = await createServerSupabase();
  // This browser only (MESITA-3808). The default, "global", revoked every
  // session the guest had: another window or phone kept drawing them signed
  // in while every call it made came back 401.
  await supabase.auth.signOut({ scope: "local" });
  revalidatePath("/", "layout");
  redirect(redirectTo);
}

import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";

/** Is a real guest signed in on this host? An anonymous session is not. */
export async function partnerSignedIn(): Promise<boolean> {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return !!user && !user.is_anonymous;
}

/** The Code, Purchases and Payouts screens: signed out, the browser goes to
 *  `/`, the one sign-in on the partners host. The partner Edge Functions
 *  stay the wall; this only spares a signed-out reader an error card. */
export async function requirePartnerSession(): Promise<void> {
  if (!(await partnerSignedIn())) redirect("/");
}

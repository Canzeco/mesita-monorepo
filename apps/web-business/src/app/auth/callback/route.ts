import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { NEXT_COOKIE, safeNextPath } from "@/lib/safe-next";

// OAuth redirect target. Google bounces back here with `?code=…`; we
// exchange it for a Supabase session cookie, then land the operator on
// post-signin, which routes to the place or the claim (MESITA-3103).
//
// The deep link a signed-out visit parked in mb_next (the OAuth redirect
// cannot carry it) is used once (MESITA-6035): it rides on to post-signin as
// `next` and the cookie is cleared, so a later sign-in in the same 15 minutes
// never lands on the old link.
//
// On failure we send the user back to / with an error flag; the parked link
// stays for the retry.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createServerSupabase();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const next = safeNextPath(request.cookies.get(NEXT_COOKIE)?.value);
      const query = next ? `?next=${encodeURIComponent(next)}` : "";
      const response = NextResponse.redirect(`${origin}/auth/post-signin${query}`);
      response.cookies.delete({ name: NEXT_COOKIE, path: "/" });
      return response;
    }
    console.error("[business auth/callback] exchangeCodeForSession:", error);
  }

  return NextResponse.redirect(`${origin}/?error=oauth_failed`);
}

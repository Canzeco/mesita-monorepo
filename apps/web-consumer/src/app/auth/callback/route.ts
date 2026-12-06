import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { consumerAuthDestination } from "@/lib/auth-redirect";
import { href } from "@/lib/routes/href";
import { anonymousBrowseOn } from "@/lib/anonymous-flag";
import {
  AUTH_NEXT_COOKIE,
  AUTH_WAY_COOKIE,
  LAST_SIGN_IN_COOKIE,
  LAST_SIGN_IN_MAX_AGE,
} from "@/components/auth/auth-ui";

// Continue with Apple or Google lands here (MESITA-5295, MESITA-5404). The
// provider sends `?code=…`; it becomes the session cookie, then post-signin
// makes the consumers row and routes to onboarding or the guest's `next`.
// The redirectTo stays the bare /auth/callback (one entry on Supabase's
// allow-list), so `next` rides in a short cookie the button set, read once
// and cleared here on every answer.
//
// request.cookies already hands back the decoded value (the button wrote it
// with encodeURIComponent), so it is not decoded again: a second decode
// threw on a literal `%` (next=/x?q=50%25off) and turned a signed-in guest's
// landing into a 500 that never cleared the cookie (MESITA-6039).
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = request.cookies.get(AUTH_NEXT_COOKIE)?.value;

  // A failure lands where the Sign panel renders with no wall in front of it:
  // /sign while anonymous browsing is on, `/` while it is off. With the flag
  // off the shell wall takes /sign too and sends a signed-out guest to
  // `/?next=/sign?error=oauth`, which nests the error into `next` and never
  // shows it (MESITA-6232).
  const failed = `${anonymousBrowseOn() ? href("sign") : "/"}?error=oauth`;
  let target = failed;
  if (code) {
    const supabase = await createServerSupabase();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) target = consumerAuthDestination(next || undefined);
    else console.error("[consumer auth/callback] exchangeCodeForSession:", error.message);
  }
  const res = NextResponse.redirect(`${origin}${target}`);
  res.cookies.delete(AUTH_NEXT_COOKIE);
  // "Last used" (MESITA-6048): the way the button left with becomes the
  // device's last way only here, after the code became a session; a guest
  // who cancels at Apple or Google keeps the tag they had.
  const way = request.cookies.get(AUTH_WAY_COOKIE)?.value;
  if (target !== failed && (way === "apple" || way === "google")) {
    res.cookies.set(LAST_SIGN_IN_COOKIE, way, {
      path: "/",
      maxAge: LAST_SIGN_IN_MAX_AGE,
      sameSite: "lax",
      secure: true,
    });
  }
  res.cookies.delete(AUTH_WAY_COOKIE);
  return res;
}

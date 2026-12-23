import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/supabase/cookies";
import { readSupabaseEnv } from "@/lib/supabase/env";

// Keeps the guest's session fresh on every request, the five-second card read
// included. Nothing here is a wall: `/<place id>` is open signed out, and each
// Edge Function decides who is asking.
export async function proxy(request: NextRequest) {
  const { url, publishableKey } = readSupabaseEnv();
  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, publishableKey, {
    cookieOptions: SESSION_COOKIE,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(toSet) {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });
  // No code between the client and getClaims (Supabase SSR docs). It checks
  // the token here, with no call to Auth unless it must be refreshed.
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};

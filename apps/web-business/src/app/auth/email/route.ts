import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { landSignedIn } from "@/lib/auth-landing";

// The email-code sign-in's hop (MESITA-7565). The code is checked in the
// browser (verifyOtp), which writes the session cookie; the browser then
// comes here so the parked deep link (mb_next) is used and cleared exactly as
// the Google callback does. No session → back to the sign-in.
export async function GET(request: NextRequest) {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${request.nextUrl.origin}/`);
  return landSignedIn(request);
}

import { NextResponse, type NextRequest } from "next/server";
import { NEXT_COOKIE, safeNextPath } from "@/lib/safe-next";

/** Where a fresh session goes: post-signin, carrying the deep link a
 *  signed-out visit parked in mb_next (MESITA-6035), which is used once and
 *  cleared. Shared by the Google callback and the email-code hop. */
export function landSignedIn(request: NextRequest): NextResponse {
  const next = safeNextPath(request.cookies.get(NEXT_COOKIE)?.value);
  const query = next ? `?next=${encodeURIComponent(next)}` : "";
  const response = NextResponse.redirect(`${request.nextUrl.origin}/auth/post-signin${query}`);
  response.cookies.delete({ name: NEXT_COOKIE, path: "/" });
  return response;
}

import { NextResponse, type NextRequest } from "next/server";
import { LANGUAGE_COOKIE, LANGUAGE_HEADER, languageFromTag, languageOf } from "@/i18n/languages";
import { accessEnds, cookieRules, renewAccess, SESSION_COOKIE, sessionCookie, sessionFrom } from "@/lib/session";

// Two things, once per request. The page's language (i18n/languages.ts): the
// link's `?lang=`, else the choice kept, else the browser's. And a signed-in
// person's access, renewed inside their 24 hours (lib/session.ts), since a
// page cannot set a cookie.
export async function proxy(request: NextRequest) {
  const renewed = await renewedSession(request);
  if (renewed) request.cookies.set(SESSION_COOKIE, renewed[1]);
  const asked = languageFromTag(request.nextUrl.searchParams.get("lang"));
  const kept = languageFromTag(request.cookies.get(LANGUAGE_COOKIE)?.value);
  const headers = new Headers(request.headers);
  headers.set(LANGUAGE_HEADER, asked ?? kept ?? languageOf(request.headers.get("accept-language")));
  const response = NextResponse.next({ request: { headers } });
  if (asked && asked !== kept) {
    response.cookies.set(LANGUAGE_COOKIE, asked, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  if (renewed) response.cookies.set(...renewed);
  return response;
}

/** The session's cookie when it must change: renewed, or emptied when Auth
 *  no longer knows it. An Auth that does not answer changes nothing. */
async function renewedSession(request: NextRequest): Promise<ReturnType<typeof sessionCookie> | null> {
  const session = sessionFrom(request.cookies.get(SESSION_COOKIE)?.value);
  if (!session || !accessEnds(session.access)) return null;
  const answer = await renewAccess(session.refresh);
  if (answer.ok) return sessionCookie({ ...session, access: answer.access, refresh: answer.refresh });
  return answer.status >= 400 && answer.status < 500 && answer.status !== 429 ? [SESSION_COOKIE, "", cookieRules(0)] : null;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon|brand/).*)"],
};

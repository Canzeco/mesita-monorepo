import { NextResponse, type NextRequest } from "next/server";
import { LANGUAGE_COOKIE, LANGUAGE_HEADER, languageFromTag, languageOf } from "@/i18n/languages";

// The page's language, decided once per request (i18n/languages.ts): the
// link's `?lang=`, else the choice kept, else the browser's.
export function proxy(request: NextRequest) {
  const asked = languageFromTag(request.nextUrl.searchParams.get("lang"));
  const kept = languageFromTag(request.cookies.get(LANGUAGE_COOKIE)?.value);
  const headers = new Headers(request.headers);
  headers.set(LANGUAGE_HEADER, asked ?? kept ?? languageOf(request.headers.get("accept-language")));
  const response = NextResponse.next({ request: { headers } });
  if (asked && asked !== kept) {
    response.cookies.set(LANGUAGE_COOKIE, asked, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 * 24 * 365 });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon|brand/).*)"],
};

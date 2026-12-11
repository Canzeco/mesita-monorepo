import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { guestAppLink, openInAppPage } from "@/lib/app-return";
import { guestWebOn } from "@/lib/guest-web";

// EVERY OLD GUEST ADDRESS WITH THE SWITCH OFF (MESITA-6437, MESITA-6438, MESITA-6439).
// Until GUEST_WEB is on (J10, MESITA-6442), a shared guest link (a place, a
// gift at /g/<token>, a table's QR, a calendar event) must keep the answer it
// has had since MESITA-6289 byte for byte: the "Open Mesita" page with the
// same path in the app. The guest pages (app/(guest)/**: the place, the map, the
// gift, the catch-all [...path]) are more specific than any old route, so this
// answers those addresses here, before them, with that page and its headers
// (no-store, no-referrer). With the switch on it does nothing. Read on every
// request (the proxy runs on Node), so the switch needs no rebuild for these
// addresses.
//
// The matcher is the guest roots of lib/app-return.ts, written out: Next
// reads it at build time and takes literals only.

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export function proxy(request: NextRequest): NextResponse {
  if (guestWebOn()) return discover(request);
  const url = request.nextUrl;
  const link = guestAppLink(url.pathname, url.searchParams);
  if (!link) {
    return new NextResponse("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return new NextResponse(openInAppPage(link), { status: 200, headers: HEADERS });
}

// DISCOVER (MESITA-6683, Pato 2026-12-11: "fuck home view. lets just use
// merge of home and search. call it Discover. it shows the map and
// searchbar"). `/` draws Search's screen (app/(guest)/search/page.tsx) under
// its own address, inside the guest layout so a place still opens as the
// panel over the map; `/search` and the old Home addresses (`/home/*`) send
// to `/`, keeping `?q=`.
function discover(request: NextRequest): NextResponse {
  const url = request.nextUrl.clone();
  if (url.pathname === "/") {
    url.pathname = "/search";
    return NextResponse.rewrite(url);
  }
  if (url.pathname === "/search" || url.pathname === "/home" || url.pathname.startsWith("/home/")) {
    const to = new URL("/", url);
    const q = url.searchParams.get("q");
    if (q) to.searchParams.set("q", q);
    return NextResponse.redirect(to, 308);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/g/:path*",
    "/r/:path*",
    "/place/:path*",
    "/pay/:path*",
    "/wallet/:path*",
    "/me/:path*",
    "/home",
    "/home/:path*",
    "/search",
    "/search/:path*",
    "/reserve/:path*",
    "/reservation/:path*",
    "/reservations/:path*",
    "/saved/:path*",
    "/sign/:path*",
  ],
};

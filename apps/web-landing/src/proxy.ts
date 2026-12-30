import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { guestAppLink, openInAppPage, walletPlaceLink } from "@/lib/app-return";
import { guestWebOn } from "@/lib/guest-web";
import { isSpanishAddress, SPANISH_ADDRESS_HEADER } from "@/lib/guide-address";
import { forwardOldHost, isOldHost } from "@/lib/old-host";

// EVERY OLD GUEST ADDRESS WITH THE SWITCH OFF (MESITA-6437, MESITA-6438, MESITA-6439).
// With GUEST_WEB off, a shared guest link (a place, a gift at /g/<token>, a
// table's QR, a calendar event) keeps the answer it has had since
// MESITA-6289 byte for byte: the "Open Mesita" page with the same path in
// the app. The guest pages (app/(guest)/**: the place, the map, the gift,
// the catch-all [...path]) are more specific than any old route, so this
// answers those addresses here, before them, with that page and its headers
// (no-store, no-referrer); `/`, which is no guest root, is a plain 404.
// With the switch on it sends `/` and the old Discover addresses to
// /discover, and marks a Spanish address (below).
//
// The matcher is the guest roots of lib/app-return.ts, written out, and all
// of rewards.mesita.ai (lib/old-host.ts): Next reads it at build time and
// takes literals only.

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export function proxy(request: NextRequest): NextResponse {
  if (isOldHost(request)) return forwardOldHost(request);
  if (guestWebOn()) return discover(request);
  const url = request.nextUrl;
  // The Guide is no old guest root: its own layout answers 404.
  if (/^(\/es)?\/discover(\/|$)/.test(url.pathname)) return NextResponse.next();
  // A place's printed QR opens Mesita Wallet (MESITA-8190).
  const link = walletPlaceLink(url.pathname) ?? guestAppLink(url.pathname, url.searchParams);
  if (!link) {
    return new NextResponse("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return new NextResponse(openInAppPage(link), { status: 200, headers: HEADERS });
}

// DISCOVER (MESITA-6683, MESITA-7297): the map lives at /discover
// (app/(guest)/discover/page.tsx). `/` sends there with a 307, so the home
// address can change again; /search and the old Home addresses (`/home/*`)
// with a 308. Both keep `?q=`. The pages read no pathname on the server, so
// an `/es/` address is marked here for its language (MESITA-8167); a mark
// that came with the request is dropped.
function discover(request: NextRequest): NextResponse {
  const { pathname, searchParams } = request.nextUrl;
  const root = pathname === "/";
  if (root || pathname === "/search" || pathname === "/home" || pathname.startsWith("/home/")) {
    const to = new URL("/discover", request.nextUrl);
    const q = searchParams.get("q");
    if (q) to.searchParams.set("q", q);
    return NextResponse.redirect(to, root ? 307 : 308);
  }
  const headers = new Headers(request.headers);
  headers.delete(SPANISH_ADDRESS_HEADER);
  if (isSpanishAddress(pathname)) headers.set(SPANISH_ADDRESS_HEADER, "1");
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    { source: "/:path*", has: [{ type: "host", value: "rewards\\.mesita\\.ai" }] },
    "/",
    "/discover/:path*",
    "/es/discover/:path*",
    "/g/:path*",
    "/guarantor/:path*",
    "/place/:path*",
    "/w/:path*",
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

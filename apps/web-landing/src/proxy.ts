import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { guestAppLink, openInAppPage } from "@/lib/app-return";
import { guestWebOn } from "@/lib/guest-web";

// A PLACE LINK WITH THE SWITCH OFF (MESITA-6437). The place pages
// (app/(guest)/place/[id]/**) take /place/<id> from the [...path] catch-all,
// which answers every old guest address with the "Open Mesita" page. Until
// GUEST_WEB is on (J10, MESITA-6442), a shared place link must keep that
// answer byte for byte, so this answers it here, before the place pages, with
// the same page and headers [...path]/route.ts sends. With the switch on it
// does nothing. Read on every request (the proxy runs on Node), so the switch
// needs no rebuild for these addresses.
// SEARCH WITH THE SWITCH OFF (MESITA-6438): app/(guest)/search/page.tsx
// shadows [...path] for /search the same way, so /search and anything under
// it get the same answer here too.

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export function proxy(request: NextRequest): NextResponse {
  if (guestWebOn()) return NextResponse.next();
  const url = request.nextUrl;
  const link = guestAppLink(url.pathname, url.searchParams);
  if (!link) {
    return new NextResponse("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  return new NextResponse(openInAppPage(link), { status: 200, headers: HEADERS });
}

export const config = {
  matcher: ["/place/:path*", "/search", "/search/:path*"],
};

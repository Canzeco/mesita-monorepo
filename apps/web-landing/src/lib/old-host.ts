import { NextResponse, type NextRequest } from "next/server";

import { isMesitaPlaceId } from "@/lib/place-route";
import { SITE_URL } from "@/lib/site";

// REWARDS.MESITA.AI ONLY FORWARDS (MESITA-8195). It was the visits card's
// site, and restaurants printed QR codes to rewards.mesita.ai/<place id>.
// Paper cannot be changed, so THIS STAYS FOR GOOD: docs/guest-web/links.md.
// The domain is on this project; the proxy sends every address of it here.

const OLD_HOST = "rewards.mesita.ai";
/** Files asked for at the root; Apple also looks for its app file there. */
const NO_FILE = new Set(["/robots.txt", "/apple-app-site-association"]);

export function isOldHost(request: NextRequest): boolean {
  return request.headers.get("host")?.split(":")[0].toLowerCase() === OLD_HOST;
}

/** `/<place id>`, with any tail, goes to the same place's /w/<place id>; any
 *  other page to the home. The query is dropped: a sign-in that was under way
 *  returned to /auth/callback with its one-time code in it. */
export function forwardOldHost(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  // Not a page. A phone or a crawler asking for a file must hear "none", never
  // the home page; and what an old open tab sends is not passed on.
  if (pathname.startsWith("/.well-known/") || NO_FILE.has(pathname)) return plain("Not found", 404);
  if (request.method !== "GET" && request.method !== "HEAD") return plain("Gone", 410);
  const id = pathname.split("/")[1] ?? "";
  if (isMesitaPlaceId(id)) return NextResponse.redirect(`${SITE_URL}/w/${id.toLowerCase()}`, 308);
  // A 307: a browser keeps a 308 for good.
  return NextResponse.redirect(SITE_URL, 307);
}

function plain(body: string, status: number): NextResponse {
  return new NextResponse(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

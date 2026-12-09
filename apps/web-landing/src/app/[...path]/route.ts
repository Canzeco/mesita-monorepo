import { guestAppLink, openInAppPage } from "@/lib/app-return";
import { guestWebOn } from "@/lib/guest-web";

// Every old guest-app address on mesita.ai (MESITA-6289): gifts, shared
// places, table QRs, calendar events. It offers the same path in the phone
// app; any other path is this site's 404 (lib/app-return.ts).
//
// With GUEST_WEB on (MESITA-6435), /sign is Sign in, and Sign in is the
// download page: a 307 to /app. Off, /sign still offers the app.
export const dynamic = "force-dynamic";

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export function GET(request: Request): Response {
  const url = new URL(request.url);
  const guestWeb = guestWebOn();
  if (guestWeb && url.pathname.split("/")[1] === "sign") {
    return Response.redirect(new URL("/app", url), 307);
  }
  const link = guestAppLink(url.pathname, url.searchParams, { guestWeb });
  if (!link) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(openInAppPage(link), { status: 200, headers: HEADERS });
}

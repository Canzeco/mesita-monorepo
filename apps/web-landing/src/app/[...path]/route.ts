import { guestAppLink, openInAppPage } from "@/lib/app-return";

// Every old guest-app address on mesita.ai (MESITA-6289): gifts, shared
// places, table QRs, calendar events. It offers the same path in the phone
// app; any other path is this site's 404 (lib/app-return.ts).
export const dynamic = "force-dynamic";

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export function GET(request: Request): Response {
  const url = new URL(request.url);
  const link = guestAppLink(url.pathname, url.searchParams);
  if (!link) return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(openInAppPage(link), { status: 200, headers: HEADERS });
}

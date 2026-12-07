import { appReturnLink, appReturnPage, appReturnRefusedPage } from "@/lib/app-return";

// /app/return?to=<app path> (MESITA-6289): where a hosted https flow (Stripe
// Checkout) comes back for the phone app. It sends the phone on to
// mesita://<app path> with the flow's own parameters; a `to` that is not an
// app path answers 400 and goes nowhere (lib/app-return.ts).
export const dynamic = "force-dynamic";

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export function GET(request: Request): Response {
  const link = appReturnLink(new URL(request.url).searchParams);
  if (!link) return new Response(appReturnRefusedPage(), { status: 400, headers: HEADERS });
  return new Response(appReturnPage(link), { status: 200, headers: HEADERS });
}

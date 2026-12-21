import { NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { NEXT_COOKIE } from "@/lib/safe-next";
import { isSameOriginRequest } from "@/lib/same-origin";

// Ends the session in this browser and sends the visitor back to the Google
// button, with the reason when there is one. The app's own redirects use it
// as a GET: post-signin with no user (MESITA-5898) and any session that is
// not a Google account, a phone sign-in left in the browser (MESITA-3105).
//
// MESITA-6035:
//   - scope "local": this browser only, never the account's sessions on
//     other devices or in the consumer and admin apps (as MESITA-3808 did for
//     the consumer app).
//   - Only the app itself may end a session (no logout CSRF): a request
//     another site started gets a page with a Sign out button instead, which
//     posts here from our own origin. It is never a redirect, so a cross-site
//     redirect chain cannot loop between here, `/` and post-signin.
//   - The parked deep link (mb_next) goes with the session.

export const dynamic = "force-dynamic";

function reasonOf(url: URL): string {
  return url.searchParams.get("error") === "google_only" ? "?error=google_only" : "";
}

async function signOut(url: URL): Promise<NextResponse> {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut({ scope: "local" });
  // 303: a POST lands on `/` as a GET.
  const response = NextResponse.redirect(`${url.origin}/${reasonOf(url)}`, 303);
  response.cookies.delete({ name: NEXT_COOKIE, path: "/" });
  return response;
}

function confirmPage(url: URL): NextResponse {
  const action = `/auth/signout${reasonOf(url)}`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Sign out · Mesita Business</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',Inter,system-ui,sans-serif;font-size:17px;color:#1a0708;background:#f2f2f2;max-width:24rem;margin:20vh auto;padding:0 16px;text-align:center">
<p>Sign out of Mesita Business?</p>
<form method="post" action="${action}"><button type="submit" style="height:50px;padding:0 20px;border-radius:9999px;border:0;background:#1a0708;color:#fff;font-size:17px;font-weight:600">Sign out</button></form>
<p><a href="/">Stay signed in</a></p>
</body></html>`;
  return new NextResponse(html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (!isSameOriginRequest(request.headers, url.origin)) return confirmPage(url);
  return signOut(url);
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (!isSameOriginRequest(request.headers, url.origin)) return confirmPage(url);
  return signOut(url);
}

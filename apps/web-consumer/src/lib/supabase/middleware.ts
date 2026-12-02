import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "./database.types";
import { isAtRoute, isOpenToAnonymous, rollHomePath, shellRoots } from "@/lib/routes/map";
import { href } from "@/lib/routes/href";
import { anonymousBrowseOn } from "@/lib/anonymous-flag";

// Routing rules. Two passes:
//
// 1. "Signed-out wall" — any path that requires a user. If the request
//    arrives without a session, we redirect to / (the auth surface) and
//    pass a `?next=` so the post-signin router lands them back here.
//
// 2. "Already-signed-in bounce" — / hosts the auth surface; signed-in
//    visitors should not see it. We bounce them through
//    /auth/post-signin which forwards to onboard or the app depending
//    on whether the profile is complete.
//
// The onboarded-vs-not check is intentionally NOT in middleware — that
// requires an Edge Function call per request, which is too expensive.
// Onboard pages and dashboards each do their own server-side check.
//
// PROTECTED_PREFIXES is a fast path, NOT the security boundary. Every route
// under app/(shell) is walled by that layout's own getUser() check. Listing
// every shell tab here means a signed-out visitor is redirected at the edge
// instead of paying for an SSR render that then redirects (MESITA-3013 added
// Home, Search and the place screens).
//
// ANONYMOUS MODE (MESITA-4246, Pato 2026-11-17): a visitor with no account
// opens Home, Search, a place and Social (`isOpenToAnonymous`, the route
// contract's one list); every other shell address goes to /sign?next=. This
// is NOT a Supabase anonymous session (MESITA-2137 removed those and
// production keeps them off): there is no session at all. ANONYMOUS_BROWSE=off
// puts the whole wall back on the next deploy.
//
// Legacy addresses (consumer-route-contract.ts › `legacy`) are NOT listed:
// next.config.ts redirects() 308s them to their canonical destination BEFORE
// middleware runs, and the destination is walled here. So are the retired
// /web and /mob surface prefixes (MESITA-3013): one 308 each to the bare path.
//
// ONE ADDRESS SPACE (MESITA-3013). The app used to live at /web/* and /mob/*
// with this proxy rewriting onto a bare route tree. The browser URL and the
// route then never matched, so every Link prefetched one URL and the tap
// pushed another: nothing was cached, the old screen stayed up for the round
// trip, and eleven patches chased the symptoms. Routes are served where they
// live now; this proxy only refreshes the session and walls signed-out guests.

const PROTECTED_PREFIXES: string[] = [
  // Every first segment a shell screen lives under: /home, /search, /place,
  // /reservation, /reservations, /wallet, /me. Read from the route
  // map (MESITA-3646), so a new screen is walled the day it lands.
  ...shellRoots(),
  // Retired first segments whose legacy-redirects.ts rows land elsewhere.
  "/pay",
  "/inbox",
  "/saved",
  "/bookings",
  "/reservations",
];

// Routes where a signed-in visitor should be bounced through post-signin.
// Only `/` now — the legacy /sign-in and /sign-up redirect routes were
// removed once external callers (landing page) were updated to `/`.
const SIGNED_IN_BOUNCE = new Set(["/"]);

/** Where a bare `/home` or `/home/places` lands: a rolled tab (Nearby 50%,
 *  Popular 25%, Social 25%; `gone` never rolls Social), every other query key
 *  kept. Null for any other address. `/home/places?row=all` never gets here:
 *  its legacy row sends it to Popular first. */
export function homeRollTarget(
  pathname: string,
  search: string,
  roll: number = Math.random(),
): string | null {
  if (pathname !== "/home" && pathname !== "/home/places") return null;
  const held = new URLSearchParams(search);
  const gone = held.get("gone") ?? undefined;
  held.delete("gone");
  const target = rollHomePath({ gone }, roll);
  const [path, query = ""] = target.split("?");
  const merged = new URLSearchParams(query);
  for (const [k, v] of held) merged.append(k, v);
  const qs = merged.toString();
  return qs ? `${path}?${qs}` : path!;
}

// Exported for the route-contract test suite (gate matrix).
export function shouldGate(
  pathname: string,
  anonymousBrowse: boolean = anonymousBrowseOn(),
): boolean {
  if (anonymousBrowse && isOpenToAnonymous(pathname)) return false;
  return PROTECTED_PREFIXES.some((prefix) => isAtRoute(pathname, prefix));
}

// Refreshes Supabase auth cookies on every request. Env vars are read at
// call time (not module load) so middleware code is import-safe during the
// build's page-data collection.
export async function updateSupabaseSession(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const pathname = request.nextUrl.pathname;

  function nextWithPathname(req: NextRequest = request) {
    const requestHeaders = new Headers(req.headers);
    // Server Components can't read their own URL. The (shell) layout needs
    // the path and the query to build a `?next=` that survives sign-in with
    // its params intact (a shared /place/<id>?ref=ig link is worthless if the
    // ref dies at the auth wall), and the loading boundaries pick the
    // target's placeholder by path.
    requestHeaders.set("x-pathname", pathname);
    requestHeaders.set("x-search", request.nextUrl.search);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  if (!url || !publishableKey) {
    // Don't kill the request just because env vars aren't injected (e.g. on
    // a preview build that hasn't been wired up yet). Pass it through; the
    // auth-dependent pages will surface a clear error themselves.
    return nextWithPathname();
  }

  let response = nextWithPathname();

  const supabase = createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = nextWithPathname(request);
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // Read the session so the SSR client refreshes the access token cookie
  // when it's near expiry. Per Supabase SSR docs: do NOT add code between
  // createServerClient() and getClaims() — random logouts otherwise.
  //
  // getClaims, NOT getUser (MESITA-2784): the project signs with ES256, so
  // the JWT is verified locally against the cached JWKS. getUser was a call
  // to Supabase Auth on EVERY request, tab taps included: ~310 ms from
  // Vercel before the next screen could commit ("from home to search … too
  // fucking slow"). This is the fast path; (shell)/layout.tsx's getUser()
  // stays the wall.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims ?? null;

  // NO ANONYMOUS SESSIONS (Pato, MESITA-2137: "there are no anonymous
  // sign-ins. should not now"). /web and /mob sign in the same way, by phone,
  // so both get the same wall. An anonymous session left over from the
  // MESITA-2066 era is a session, not an account, and counts as signed out.
  const registered = claims !== null && claims.is_anonymous !== true;

  // Every early return below is a NEW response. Carry whatever setAll wrote
  // (a refreshed token) onto it, or the redirect silently logs the guest out.
  function redirectKeepingSession(dest: URL) {
    const redirected = NextResponse.redirect(dest);
    for (const cookie of response.cookies.getAll()) {
      redirected.cookies.set(cookie);
    }
    return redirected;
  }

  // Bare /home and /home/places roll a tab, open to every visitor
  // (MESITA-5442). A 307 that no cache keeps, so every visit rolls again.
  const rolled = homeRollTarget(pathname, request.nextUrl.search);
  if (rolled) {
    const dest = request.nextUrl.clone();
    const [rolledPath, rolledQuery = ""] = rolled.split("?");
    dest.pathname = rolledPath!;
    dest.search = rolledQuery ? `?${rolledQuery}` : "";
    const res = redirectKeepingSession(dest);
    res.headers.set("Cache-Control", "no-store");
    return res;
  }

  // Signed-out wall (phone OTP), now the Sign tab (MESITA-4246).
  if (shouldGate(pathname) && !registered) {
    const signInUrl = request.nextUrl.clone();
    signInUrl.pathname = href("sign");
    signInUrl.search = `?next=${encodeURIComponent(
      pathname + request.nextUrl.search,
    )}`;
    return redirectKeepingSession(signInUrl);
  }

  // A signed-out `/` opens Home (MESITA-4246): the app is browsable without
  // an account. An old link's `/?next=` goes to Sign with it.
  if (!registered && pathname === "/" && anonymousBrowseOn()) {
    const dest = request.nextUrl.clone();
    const incoming = request.nextUrl.searchParams.get("next");
    // Home rolls its tab here, one hop (MESITA-5436).
    dest.pathname = incoming ? href("sign") : rollHomePath();
    dest.search = incoming ? `?next=${encodeURIComponent(incoming)}` : "";
    return redirectKeepingSession(dest);
  }

  // Already-signed-in bounce. We keep the user's own `?next=` intact so a
  // deep link that forced a sign-in still lands at the original target.
  if (registered && SIGNED_IN_BOUNCE.has(pathname)) {
    const bounce = request.nextUrl.clone();
    bounce.pathname = "/auth/post-signin";
    const incomingNext = request.nextUrl.searchParams.get("next");
    const safeNext =
      incomingNext &&
      incomingNext.startsWith("/") &&
      !incomingNext.startsWith("//")
        ? incomingNext
        : null;
    bounce.search = safeNext ? `?next=${encodeURIComponent(safeNext)}` : "";
    return redirectKeepingSession(bounce);
  }

  return response;
}

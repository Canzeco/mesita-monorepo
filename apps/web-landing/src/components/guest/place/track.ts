"use client";

import { useEffect } from "react";

import { anonymousSessionId } from "@/lib/anonymous";
import { invokeEF } from "@/lib/api/_invoke";
import { browserSupabase } from "@/lib/supabase/browser";

import { isMesitaPlaceId } from "./place-links";

// THE PLACE SCREEN'S TWO COUNTS on the web (MESITA-6437), as the old guest
// web and the phone send them. Both are fire-and-forget: a count that could
// not be made is never the visitor's problem.
//
//   1. A share link was opened (`?s=<code>`, MESITA-5060):
//      consumer-share-open-track, OPEN to a visitor and verify_jwt=false.
//      The code leaves the address at once, so a reload or a re-share does not
//      carry the friend's code. No `mesita_share` cookie: nobody signs in on
//      the web, so there is no sign-in to hand it to.
//   2. The place was viewed: consumer-activity-track { kind: "viewed",
//      place_id, anonymous_id }, Mesita places only, as the phone's
//      recordView sends it. The anonymous gate lets a view through; the
//      gateway (verify_jwt=true) takes the publishable key (probed
//      2026-12-08: the function answered, not the gateway).

export const SHARE_PARAM = "s";
const VISITOR_KEY = "mesita.visitor";

export function isShareCode(v: unknown): v is string {
  return typeof v === "string" && /^[a-z0-9]{8}$/.test(v);
}

/** The place a link names, from a /place/<id or slug> path. */
export function placeRefFromPath(pathname: string): string | null {
  const m = /^\/place\/([^/?#]+)/.exec(pathname);
  if (!m) return null;
  let ref: string;
  try {
    ref = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  return /^[A-Za-z0-9-]{1,120}$/.test(ref) && ref !== "google" ? ref : null;
}

/** This browser's random id for share opens (one row per code, place and
 *  browser). Never an account. */
function visitorId(): string | null {
  try {
    let v = localStorage.getItem(VISITOR_KEY);
    if (!v || !/^[A-Za-z0-9_-]{8,64}$/.test(v)) {
      v = crypto.randomUUID().replace(/-/g, "");
      localStorage.setItem(VISITOR_KEY, v);
    }
    return v;
  } catch {
    return null;
  }
}

/** The page was opened from a share link: take `?s=` off the address and
 *  record the open. Never throws. */
export function recordShareOpen(): void {
  try {
    const url = new URL(window.location.href);
    const code = url.searchParams.get(SHARE_PARAM);
    if (code === null) return;
    url.searchParams.delete(SHARE_PARAM);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    if (!isShareCode(code)) return;
    const visitor = visitorId();
    if (!visitor) return;
    const place = placeRefFromPath(url.pathname);
    void invokeEF(browserSupabase(), "consumer-share-open-track", {
      code,
      visitor,
      ...(place ? { place } : {}),
    }).catch(() => undefined);
  } catch {
    // No count.
  }
}

/** One anonymous view of a Mesita place. Never throws. */
export function recordView(placeId: string): void {
  if (!isMesitaPlaceId(placeId)) return;
  try {
    void invokeEF(browserSupabase(), "consumer-activity-track", {
      kind: "viewed",
      place_id: placeId,
      anonymous_id: anonymousSessionId(),
    }).catch(() => undefined);
  } catch {
    // No client: nothing to count with.
  }
}

/** Both counts, once per place the screen shows; `on` false counts nothing. */
export function usePlaceTracking(placeId: string, on = true): void {
  useEffect(() => {
    if (!on) return;
    recordShareOpen();
    recordView(placeId);
  }, [placeId, on]);
}

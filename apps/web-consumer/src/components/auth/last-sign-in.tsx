"use client";

import { useSyncExternalStore } from "react";
import { LAST_SIGN_IN_COOKIE, LAST_SIGN_IN_MAX_AGE } from "./auth-ui";

// "LAST USED" (MESITA-5334, Pato's pick 3A): phone, Google and Apple each
// make their own account, so a guest who signed up by phone and later taps
// Google lands in an empty one. This device remembers the way it last
// signed in with, and that button wears a small "Last used" tag.
//
// The memory is one cookie (MESITA-6048): the phone writes it here on a
// verified code; Apple and Google get it from /auth/callback once the
// provider's code really became a session, so a cancelled round trip
// leaves the tag where it was. Nothing about it is stored on the server.
// A device that remembered its way in localStorage before still shows the
// tag until it signs in again.

export type SignWay = "phone" | "google" | "apple";

const LEGACY_KEY = "mesita_last_sign_in";
const WAYS: readonly SignWay[] = ["phone", "google", "apple"];

export function isSignWay(value: unknown): value is SignWay {
  return WAYS.includes(value as SignWay);
}

function readCookie(): string | null {
  const prefix = `${LAST_SIGN_IN_COOKIE}=`;
  for (const part of document.cookie.split(";")) {
    const pair = part.trim();
    if (pair.startsWith(prefix)) return pair.slice(prefix.length);
  }
  return null;
}

function read(): SignWay | null {
  const fromCookie = readCookie();
  if (isSignWay(fromCookie)) return fromCookie;
  try {
    const legacy = window.localStorage.getItem(LEGACY_KEY);
    return isSignWay(legacy) ? legacy : null;
  } catch {
    return null;
  }
}

/** Phone calls it on a verified code. Apple and Google never do: the
 *  callback writes the same cookie after the code exchange succeeds. */
export function rememberSignWay(way: SignWay) {
  document.cookie = `${LAST_SIGN_IN_COOKIE}=${way}; path=/; max-age=${LAST_SIGN_IN_MAX_AGE}; samesite=lax; secure`;
}

const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
};

/** The way this device last signed in with; null on the server's render. */
export function useLastSignWay(): SignWay | null {
  return useSyncExternalStore(subscribe, read, () => null);
}

/** The small pill at a sign-in button's right edge. */
export function LastUsedTag() {
  return (
    <span className="absolute top-1/2 right-4 -translate-y-1/2 rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold text-white">
      Last used
    </span>
  );
}

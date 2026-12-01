"use client";

import { useSyncExternalStore } from "react";

// "LAST USED" (MESITA-5334, Pato's pick 3A): phone, Google and Apple each
// make their own account, so a guest who signed up by phone and later taps
// Google lands in an empty one. This device remembers the way it last
// signed in with, and that button wears a small "Last used" tag. Local
// only: nothing about it is stored on the server.

export type SignWay = "phone" | "google" | "apple";

const KEY = "mesita_last_sign_in";
const WAYS: readonly SignWay[] = ["phone", "google", "apple"];

function read(): SignWay | null {
  try {
    const value = window.localStorage.getItem(KEY);
    return WAYS.includes(value as SignWay) ? (value as SignWay) : null;
  } catch {
    return null;
  }
}

/** Phone calls it on a verified code; Apple and Google when they leave for
 *  the provider (the round trip ends on the server, which cannot reach this). */
export function rememberSignWay(way: SignWay) {
  try {
    window.localStorage.setItem(KEY, way);
  } catch {
    // Private mode or storage off: the tag is a hint, never a blocker.
  }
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

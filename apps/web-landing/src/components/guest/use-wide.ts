"use client";

import { useSyncExternalStore } from "react";

// md and up (48rem), read live. The server and the first client paint say
// "not wide", so the phone's markup is what the server sends; a wide window
// swaps after hydration. Used only to keep one copy of a heavy screen mounted
// (MESITA-6493), never for layout, which stays CSS breakpoints.
const WIDE = "(min-width: 48rem)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function useWide(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

/** Its children below md only: a wide window unmounts them. */
export function PhoneOnly({ children }: { children: React.ReactNode }) {
  return useWide() ? null : children;
}

"use client";

import { useSyncExternalStore } from "react";

import { CAPABILITY_DEFAULTS, type Capabilities } from "@/lib/capabilities";

// WHAT IS ON, AS THE LAST READ SAID IT (MESITA-7700): Discover's rows, the
// map card and Memo's cards carry no `capabilities` of their own, so the
// catalog load (consumer-places-list) and an open place (consumer-place-get)
// note the answer here and every button reads it. Before any answer, and on
// the server, it is the defaults: nothing hidden.

let current: Readonly<Capabilities> = CAPABILITY_DEFAULTS;
const listeners = new Set<() => void>();

/** Keep a read's answer. The same states keep the same object, so nothing redraws. */
export function noteCapabilities(next: Capabilities): void {
  if (
    next.reservations === current.reservations &&
    next.payments === current.payments &&
    next.premier === current.premier &&
    next.rewards === current.rewards
  )
    return;
  current = { ...next };
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

export function useCapabilities(): Readonly<Capabilities> {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => CAPABILITY_DEFAULTS,
  );
}

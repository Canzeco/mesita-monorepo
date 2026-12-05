"use client";

// How a screen hears the guest's Realtime channel (MESITA-5731): react to one
// kind of event. The handler gets `{ kind, id?, resync }`; on `resync` the
// channel was away and events may be lost, so re-read once. Either way the
// screen re-reads through its Edge Function: an event never carries data.
//
// Outside the provider, with the flag off or signed out, the handler is
// simply never called, so a screen keeps reading the way it does today.

import { useContext, useEffect, useRef } from "react";
import { LiveListenersContext } from "./RealtimeProvider";
import type { LiveHandler } from "./live-channel";

export type { LiveEvent, LiveHandler } from "./live-channel";

export function useLiveEvent(kind: string, handler: LiveHandler): void {
  const listeners = useContext(LiveListenersContext);
  // The latest handler, so an inline arrow does not re-register every render.
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!listeners) return;
    return listeners.add(kind, (event) => latest.current(event));
  }, [listeners, kind]);
}

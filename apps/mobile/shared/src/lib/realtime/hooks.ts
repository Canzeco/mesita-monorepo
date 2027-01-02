// How a screen hears the guest's Realtime channel (MESITA-5814). The handler
// gets `{ kind, id?, resync }`; on `resync` the channel was away (or the
// safety read came round) and events may be lost, so re-read once. Either way
// the screen re-reads through its Edge Function: an event never carries data.
//
// Outside the provider, with the flag off or signed out, a handler is simply
// never called and useLiveConnected is false, so a screen keeps reading the
// way it did before Realtime.

import { useCallback, useContext, useEffect, useRef, useSyncExternalStore } from "react";

import { LiveListenersContext } from "./context";
import { type LiveHandler } from "./live-channel";

/** React to one kind of event on the guest's channel. */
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

/** Whether the guest's channel is joined right now: a screen that keeps a
 *  timed read only as a fallback runs it while this is false. */
export function useLiveConnected(): boolean {
  const listeners = useContext(LiveListenersContext);
  const subscribe = useCallback(
    (onChange: () => void) => (listeners ? listeners.watchLive(onChange) : () => {}),
    [listeners],
  );
  return useSyncExternalStore(subscribe, () => listeners?.live ?? false);
}

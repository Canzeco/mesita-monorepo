"use client";

// How a Social feed hears new posts (MESITA-5798): while the screen is
// mounted it holds the shared `feed:all` channel open, and the handler hears
// `{ kind: "feed", id: <place id>, resync: false }` for each like the feed
// would show, or `{ resync: true }` after the channel was away. The event is
// a hint for a count, never the post: the screen loads posts through
// consumer-activity-list when the guest asks.
//
// Returns whether the channel is joined right now. A screen that polls keeps
// polling while this is false (signed out, the flag off, the socket down) and
// stops while it is true.

import { useContext, useEffect, useRef } from "react";
import { LiveFeedContext } from "./RealtimeProvider";
import { FEED_KIND, type LiveHandler } from "./live-channel";

export function useLiveFeed(handler: LiveHandler): boolean {
  const feed = useContext(LiveFeedContext);
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  }, [handler]);

  const listeners = feed?.listeners ?? null;
  const hold = feed?.hold ?? null;
  useEffect(() => {
    if (!listeners || !hold) return;
    const off = listeners.add(FEED_KIND, (event) => latest.current(event));
    const release = hold();
    return () => {
      release();
      off();
    };
  }, [listeners, hold]);

  return feed?.joined ?? false;
}

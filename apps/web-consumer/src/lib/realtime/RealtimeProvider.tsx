"use client";

// The guest's one Realtime channel, for every screen under the (shell) layout
// (MESITA-5731; spec L1). The layout mounts it beside the identity provider
// with the signed-in member's id and the server's `realtime` flag (read with
// the profile by consumer-profile-get). Off, signed out, or not yet a member:
// no socket, no channel, and every screen behaves as it did before Realtime.
//
// Screens never open a channel: they listen with `useLiveEvent(kind,
// handler)` (use-live-event.ts). The channel's life (join, rejoin, resync) is
// live-channel.ts.
//
// THE FEED'S CHANNEL (MESITA-5798): the shared topic `feed:all` is joined on
// the same socket only while a Social feed is open (useLiveFeed holds it), so
// a guest on any other screen hears no one's likes. Its listeners are their
// own registry: a rejoin of one channel makes only its own listeners re-read.

import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import {
  FEED_TOPIC,
  LiveChannel,
  LiveListeners,
  userTopic,
  type RealtimeClientLike,
} from "./live-channel";

/** The listeners of the guest's channel; null outside a provider. */
export const LiveListenersContext = createContext<LiveListeners | null>(null);

/** The feed's channel as a screen sees it: its listeners, a hold that keeps
 *  it joined while the screen is open, and whether it is joined now. */
export type LiveFeed = {
  listeners: LiveListeners;
  hold: () => () => void;
  joined: boolean;
};

/** The feed's channel; null outside a provider. */
export const LiveFeedContext = createContext<LiveFeed | null>(null);

export function RealtimeProvider({
  userId,
  enabled,
  children,
}: {
  /** The signed-in member's auth user id; null opens nothing. */
  userId: string | null;
  /** The server's `realtime` flag; false opens nothing. */
  enabled: boolean;
  children: ReactNode;
}) {
  // One registry for the provider's life: a screen's listener survives the
  // channel being closed and opened again.
  const [listeners] = useState(() => new LiveListeners());
  const [feedListeners] = useState(() => new LiveListeners());
  // How many open feeds hold the feed's channel, and whether any does.
  const feedHolds = useRef(0);
  const [feedWanted, setFeedWanted] = useState(false);
  const [feedJoined, setFeedJoined] = useState(false);
  const holdFeed = useCallback(() => {
    feedHolds.current += 1;
    setFeedWanted(true);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      feedHolds.current -= 1;
      if (feedHolds.current === 0) setFeedWanted(false);
    };
  }, []);
  const feed = useMemo<LiveFeed>(
    () => ({ listeners: feedListeners, hold: holdFeed, joined: feedJoined }),
    [feedListeners, holdFeed, feedJoined],
  );

  useEffect(() => {
    if (!enabled || !userId) return;
    let client;
    try {
      client = createBrowserSupabase();
    } catch (err) {
      console.error("[realtime] no Supabase client:", err);
      return;
    }
    // The browser client is the app's one singleton, so its socket is the
    // guest's one connection. Its channel types carry overloads this file
    // does not use; live-channel.ts names the slice it needs.
    const live = new LiveChannel(
      client as unknown as RealtimeClientLike,
      userTopic(userId),
      listeners,
    );
    live.start();

    const onVisibility = () => {
      if (document.visibilityState === "hidden") live.hidden();
      else live.visible();
    };
    const onOnline = () => live.visible();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    // Sign-out closes the channel at once, before the layout re-renders
    // without a user.
    const { data: auth } = client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") live.stop();
    });

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      auth.subscription.unsubscribe();
      live.stop();
    };
  }, [enabled, userId, listeners]);

  // The feed's channel, while a feed is open: the same client, so the same
  // socket.
  useEffect(() => {
    if (!enabled || !userId || !feedWanted) return;
    let client;
    try {
      client = createBrowserSupabase();
    } catch (err) {
      console.error("[realtime] no Supabase client:", err);
      return;
    }
    const live = new LiveChannel(
      client as unknown as RealtimeClientLike,
      FEED_TOPIC,
      feedListeners,
      undefined,
      setFeedJoined,
    );
    live.start();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") live.hidden();
      else live.visible();
    };
    const onOnline = () => live.visible();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    const { data: auth } = client.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") live.stop();
    });
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      auth.subscription.unsubscribe();
      live.stop();
      setFeedJoined(false);
    };
  }, [enabled, userId, feedWanted, feedListeners]);

  return (
    <LiveListenersContext.Provider value={listeners}>
      <LiveFeedContext.Provider value={feed}>
        {children}
      </LiveFeedContext.Provider>
    </LiveListenersContext.Provider>
  );
}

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

import { createContext, useEffect, useState, type ReactNode } from "react";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import {
  LiveChannel,
  LiveListeners,
  type RealtimeClientLike,
} from "./live-channel";

/** The listeners of the guest's channel; null outside a provider. */
export const LiveListenersContext = createContext<LiveListeners | null>(null);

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
      userId,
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

  return (
    <LiveListenersContext.Provider value={listeners}>
      {children}
    </LiveListenersContext.Provider>
  );
}

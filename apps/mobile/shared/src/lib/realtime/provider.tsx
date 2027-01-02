// The guest's one Realtime channel, for every screen (MESITA-5814,
// MESITA-5731). The root layout mounts it with the
// signed-in member's id and the server's `realtime` flag (consumer-profile-get
// answers it beside the row). Off, signed out, or not yet a member: no
// socket, no channel, and every screen reads as it did before Realtime.
//
// THE FRONT OWNS THE SOCKET: the channel opens while the app is in front and
// closes when it goes to the background (removing the last channel closes the
// socket), so a phone in a pocket holds no connection. Back in front a fresh
// channel opens, and once it is joined every listener re-reads once: what was
// said while away is lost.
//
// THE SAFETY READ (MESITA-5891): a joined channel can still hear nothing (the
// database drops an event when realtime.messages has no partition for today),
// so while joined every listener re-reads once every SAFETY_MS. Slow on
// purpose: events are the freshness source.

import { useEffect, useRef, useState, type ReactNode } from "react";

import { supabase } from "@/lib/supabase";

import { LiveListenersContext } from "./context";
import { LiveChannel, LiveListeners, userTopic, type RealtimeClientLike } from "./live-channel";
import { useInFront } from "./use-in-front";

/** While the guest's channel is joined, every listener re-reads this often. */
const SAFETY_MS = 5 * 60_000;

// supabase-js's channel types carry overloads this folder does not use;
// live-channel.ts names the slice it needs. The app's one client, so its
// socket is the guest's one connection.
const client = supabase as unknown as RealtimeClientLike;

/** One channel on `topic` while `open`: closed on sign-out at once, and every
 *  listener re-reads once when a channel that follows an earlier one joins. */
function useChannel(
  open: boolean,
  topic: string | null,
  listeners: LiveListeners,
  safetyMs: number,
) {
  // An earlier channel of this registry was closed: the next join re-reads.
  const away = useRef(false);

  useEffect(() => {
    if (!open || !topic) return;
    let safety: ReturnType<typeof setInterval> | null = null;
    const live = new LiveChannel(client, topic, listeners, (joined) => {
      if (safety) clearInterval(safety);
      safety = null;
      if (joined) {
        if (away.current) listeners.resync();
        away.current = false;
        safety = setInterval(() => listeners.resync(), safetyMs);
      }
    });
    live.start();
    const { data: auth } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") live.stop();
    });
    return () => {
      auth.subscription.unsubscribe();
      live.stop();
      if (safety) clearInterval(safety);
      away.current = true;
    };
  }, [open, topic, listeners, safetyMs]);
}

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
  const front = useInFront();
  const open = enabled && userId !== null && front;

  useChannel(open, userId ? userTopic(userId) : null, listeners, SAFETY_MS);

  return (
    <LiveListenersContext.Provider value={listeners}>
      {children}
    </LiveListenersContext.Provider>
  );
}

// The guest's one Realtime channel, for every screen (MESITA-5814, the web's
// RealtimeProvider of MESITA-5731). The root layout mounts it with the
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
//
// THE FEED'S CHANNEL (MESITA-5798): `feed:all` is joined on the same socket
// only while a Social feed is on screen (useLiveFeed holds it while its
// screen is focused, MESITA-5936: Home stays mounted under the other tabs),
// so a guest on any other screen hears no one's likes. Its listeners are
// their own registry; a return re-reads once, as after any time away.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";

import { supabase } from "@/lib/supabase";

import { LiveFeedContext, LiveListenersContext, type LiveFeed } from "./context";
import { FEED_TOPIC, LiveChannel, LiveListeners, userTopic, type RealtimeClientLike } from "./live-channel";

/** While the guest's channel is joined, every listener re-reads this often. */
export const SAFETY_MS = 5 * 60_000;

// supabase-js's channel types carry overloads this folder does not use;
// live-channel.ts names the slice it needs. The app's one client, so its
// socket is the guest's one connection.
const client = supabase as unknown as RealtimeClientLike;

/** True while the app is in front. "inactive" (a pulled-down notification
 *  shade, the app switcher) is still in front: only the background closes. */
function useInFront(): boolean {
  const [front, setFront] = useState(() => AppState.currentState !== "background");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setFront(state !== "background"));
    return () => sub.remove();
  }, []);
  return front;
}

/** One channel on `topic` while `open`: closed on sign-out at once, and every
 *  listener re-reads once when a channel that follows an earlier one joins. */
function useChannel(
  open: boolean,
  topic: string | null,
  listeners: LiveListeners,
  onJoined: (joined: boolean) => void,
  safetyMs: number | null,
) {
  // An earlier channel of this registry was closed: the next join re-reads.
  const away = useRef(false);
  const latestJoined = useRef(onJoined);
  useEffect(() => {
    latestJoined.current = onJoined;
  }, [onJoined]);

  useEffect(() => {
    if (!open || !topic) return;
    let safety: ReturnType<typeof setInterval> | null = null;
    const live = new LiveChannel(client, topic, listeners, (joined) => {
      if (safety) clearInterval(safety);
      safety = null;
      if (joined) {
        if (away.current) listeners.resync();
        away.current = false;
        if (safetyMs) safety = setInterval(() => listeners.resync(), safetyMs);
      }
      latestJoined.current(joined);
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
  const [feedListeners] = useState(() => new LiveListeners());
  const front = useInFront();
  const open = enabled && userId !== null && front;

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

  const ignore = useCallback(() => {}, []);
  useChannel(open, userId ? userTopic(userId) : null, listeners, ignore, SAFETY_MS);
  // The feed has no safety read: a re-read would move the list under the
  // guest (MESITA-5798); the strip and a pull read it.
  useChannel(open && feedWanted, FEED_TOPIC, feedListeners, setFeedJoined, null);

  return (
    <LiveListenersContext.Provider value={listeners}>
      <LiveFeedContext.Provider value={feed}>{children}</LiveFeedContext.Provider>
    </LiveListenersContext.Provider>
  );
}

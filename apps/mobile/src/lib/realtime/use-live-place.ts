// A place's private topic on the phone (MESITA-6360), the web-business
// PlaceLive of MESITA-5806.
//
// While `on` (the owner's Monitor page is on screen and the server's
// `realtime` flag is on) one channel joins `place:<place id>` on the app's one
// socket; who may join is the database's answer (a live member of the place,
// or Mesita staff). The server is the only sender: `{ kind, id? }` on the
// event `change`, a nudge to re-read through the Edge Function, never data.
//
// The channel is open only while the app is in front, as the guest's own
// (provider.tsx): back in front, or back on the page, a fresh channel joins
// and the handler hears one `{ resync: true }`, because what was said while
// away is lost.

import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { supabase } from "@/lib/supabase";

import { LiveChannel, LiveListeners, type LiveEvent, type LiveHandler, type RealtimeClientLike } from "./live-channel";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The topic a place's channel joins, as the server names it; null for
 *  anything that is not a place id. */
export function placeTopic(placeId: string | null | undefined): string | null {
  return placeId && UUID.test(placeId) ? `place:${placeId.toLowerCase()}` : null;
}

/** Every event of every kind, and every re-read, to one handler. */
class AllListeners extends LiveListeners {
  constructor(private readonly hear: (event: LiveEvent) => void) {
    super();
  }

  override emit(event: LiveEvent): void {
    this.call(event);
  }

  override resync(): void {
    this.call({ kind: "resync", resync: true });
  }

  private call(event: LiveEvent) {
    try {
      this.hear(event);
    } catch (err) {
      console.error("[realtime] a place listener threw:", err);
    }
  }
}

// The app's one client, so the place's channel rides the guest's one socket.
const client = supabase as unknown as RealtimeClientLike;

/** Hear a place's events while `on`; `handler` may change every render.
 *  Returns whether the channel is joined now. */
export function useLivePlace(placeId: string | null | undefined, on: boolean, handler: LiveHandler): boolean {
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  }, [handler]);

  const [front, setFront] = useState(() => AppState.currentState !== "background");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setFront(state !== "background"));
    return () => sub.remove();
  }, []);

  const topic = placeTopic(placeId);
  const open = on && front && topic !== null;
  const [joined, setJoined] = useState(false);
  // An earlier channel on this screen was closed: the next join re-reads.
  const away = useRef(false);

  useEffect(() => {
    if (!open || !topic) return;
    const listeners = new AllListeners((event) => latest.current(event));
    const live = new LiveChannel(client, topic, listeners, (j) => {
      setJoined(j);
      if (j && away.current) {
        away.current = false;
        listeners.resync();
      }
    });
    live.start();
    return () => {
      // stop() reports the channel as no longer joined.
      live.stop();
      away.current = true;
    };
  }, [open, topic]);

  return open && joined;
}

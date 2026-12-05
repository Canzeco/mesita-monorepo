"use client";

// The place's one Realtime channel (MESITA-5806; spec L1).
//
// The place layout mounts <PlaceLive> once for the place whose pages are
// open: it joins the private topic `place:<place id>` and leaves it when the
// owner leaves the place (the layout unmounts). Every list under it listens
// through usePlaceEvent, so the console holds one channel per open place,
// never one per list. Who may join is the database's answer (a live member of
// the place, or Mesita staff); the server is the only sender, and only with
// the flag `realtime` on. With the flag off nothing is opened here and the
// pages behave as before.
//
// An event is a nudge, { kind, id }: something of that kind changed at this
// place. The page re-reads through its Edge Function; nothing is read from
// the event but that.

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { browserSupabase } from "@/lib/supabase/browser";

/** What the place's channel hears. */
export type PlaceEvent = { kind: string; id?: string };

type Listener = (event: PlaceEvent) => void;

/** The Broadcast event every topic carries (_shared/core/realtime.ts). */
const EVENT = "change";

const PlaceEvents = createContext<Set<Listener> | null>(null);

/** The topic a place's channel joins, as the server names it. */
export function placeTopic(placeId: string): string {
  return `place:${placeId.toLowerCase()}`;
}

/** The event as the server sends it, or null when it is not one. Pure. */
export function placeEventOf(payload: unknown): PlaceEvent | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const { kind, id } = payload as Record<string, unknown>;
  if (typeof kind !== "string" || !kind) return null;
  return typeof id === "string" ? { kind, id } : { kind };
}

export function PlaceLive({ placeId, on, children }: { placeId: string; on: boolean; children: React.ReactNode }) {
  // One listener set for the life of this place's pages.
  const [listeners] = useState(() => new Set<Listener>());

  useEffect(() => {
    if (!on) return;
    const supabase = browserSupabase();
    const channel = supabase.channel(placeTopic(placeId), { config: { private: true } });
    let gone = false;
    channel.on("broadcast", { event: EVENT }, (message) => {
      const event = placeEventOf((message as { payload?: unknown }).payload);
      if (event) for (const fn of listeners) fn(event);
    });
    // The signed-in owner's token, so the private join is judged as them.
    void supabase.realtime.setAuth().then(() => {
      if (gone) return;
      channel.subscribe((status, err) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("[realtime] place channel", status, err?.message ?? "");
        }
      });
    });
    return () => {
      gone = true;
      void supabase.removeChannel(channel);
    };
  }, [placeId, on, listeners]);

  return <PlaceEvents.Provider value={listeners}>{children}</PlaceEvents.Provider>;
}

/** Hear the open place's events; `fn` may change every render. Outside a
 *  <PlaceLive>, or with the flag off, nothing ever arrives. */
export function usePlaceEvent(fn: Listener): void {
  const listeners = useContext(PlaceEvents);
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  useEffect(() => {
    if (!listeners) return;
    const call: Listener = (e) => latest.current(e);
    listeners.add(call);
    return () => {
      listeners.delete(call);
    };
  }, [listeners]);
}

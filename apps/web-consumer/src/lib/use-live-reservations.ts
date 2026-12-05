"use client";

// THE GUEST'S LIVE TABLES, BY PLACE (MESITA-4453): one
// consumer-reservations-list read (upcoming = pending or confirmed, slot
// within the 4h grace) for a whole list of places, kept in the screen cache
// so Home's rows wear their badge at once on the way back. A guest holds at
// most one live table per place (MESITA-3640). Signed out, or a failed read:
// no tables, no badges.
//
// LIVE (MESITA-5800): the server tells the guest's Realtime channel
// `{ kind: "reservation", id }` whenever a reservation's shown status can
// change (its stored status, a booking call starting or ending). Every
// reservation read listens through useReservationEvents and reads again, so
// Bookings, Home's badges and an open reservation page move from Pending to
// Calling and on as it happens. The event carries no status: the re-read is
// the server's answer. With the channel down (or the `realtime` flag off)
// nothing arrives and the 60-second read stays the freshness source.

import { useMemo } from "react";
import { apiListReservations, RESERVATIONS_KEY } from "@/lib/api/reservations";
import { useViewer } from "@/lib/identity-context";
import { reservationStatus, type ReservationStatusKey } from "@/lib/reservation-status";
import { whenLine } from "@/lib/reservation-when";
import { useLiveEvent, type LiveEvent } from "@/lib/realtime/use-live-event";
import { invalidateCached } from "@/lib/screen-cache";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { useCachedQuery } from "@/lib/use-cached-query";

export const LIVE_RESERVATIONS_KEY = "live-reservations";

/** The realtime kind a reservation change arrives as (server: tellGuest in
 *  _shared/reservations/reservation-doc.ts). */
export const RESERVATION_EVENT = "reservation";

/**
 * Read the guest's reservations again when the server says one changed, or
 * after the channel was away (`resync`): the kept lists (Bookings, Home's
 * badges) are dropped, so every mounted reader asks again and a later one
 * does not paint the old answer. `onEvent` is for a screen with a read of its
 * own (the reservation page). Outside the Realtime provider, with the flag
 * off or signed out, nothing is ever heard.
 */
export function useReservationEvents(onEvent?: (event: LiveEvent) => void): void {
  useLiveEvent(RESERVATION_EVENT, (event) => {
    invalidateCached(RESERVATIONS_KEY);
    invalidateCached(LIVE_RESERVATIONS_KEY);
    onEvent?.(event);
  });
}

/** A live table as a card shows it. */
export type LiveTable = {
  /** "Thu 19 · 20:00" on the place's clock. */
  when: string;
  /** The reservation's catalog status (MESITA-5642): the card says its label. */
  status: ReservationStatusKey;
  label: string;
};

export function useLiveReservations(): ReadonlyMap<string, LiveTable> {
  const supabase = useBrowserSupabase();
  const signedIn = useViewer() !== "anonymous";
  useReservationEvents();
  const { data } = useCachedQuery(
    signedIn ? LIVE_RESERVATIONS_KEY : null,
    () =>
      apiListReservations(supabase, { scope: "upcoming", limit: 100 }).then(
        (r) => r.reservations,
      ),
    { ttl: 60_000 },
  );
  return useMemo(() => {
    const byPlace = new Map<string, LiveTable>();
    for (const row of data ?? []) {
      const placeId = row.place?.id;
      if (!placeId || byPlace.has(placeId)) continue;
      // "Thu 19 Nov · 20:00" → "Thu 19 · 20:00": half a phone card is narrow.
      const [day = "", time = ""] = whenLine(row.reserved_at, row.place?.timezone || null).split(" · ");
      const short = day.split(" ").slice(0, 2).join(" ");
      const status = reservationStatus(row);
      byPlace.set(placeId, {
        when: time ? `${short} · ${time}` : short,
        status: status.key,
        label: status.label,
      });
    }
    return byPlace;
  }, [data]);
}

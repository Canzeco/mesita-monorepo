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
// change (its stored status, a booking call starting or ending). ONE listener
// per tab hears it (ReservationEventsProvider, mounted once by the shell,
// MESITA-5890): it drops the kept reservation lists once, so every mounted
// reader (Bookings, Home's badges, Saved) asks again, and hands the event to
// the screens with a read of their own (useReservationEvents with a handler:
// an open reservation page). Several cards on screen are not several
// listeners. The event carries no status: the re-read is the server's answer.
// With the channel down (or the `realtime` flag off) nothing arrives and the
// 60-second read stays the freshness source.

import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { apiListReservations, RESERVATIONS_KEY } from "@/lib/api/reservations";
import { useViewer } from "@/lib/identity-context";
import {
  reservationStatus,
  type ReservationStatusKey,
} from "@/lib/reservation-status";
import { whenLine } from "@/lib/reservation-when";
import { useLiveEvent, type LiveEvent } from "@/lib/realtime/use-live-event";
import { invalidateCached } from "@/lib/screen-cache";
import { useBrowserSupabase } from "@/lib/supabase/browser";
import { useCachedQuery } from "@/lib/use-cached-query";

export const LIVE_RESERVATIONS_KEY = "live-reservations";

/** The realtime kind a reservation change arrives as (server: tellGuest in
 *  _shared/reservations/reservation-doc.ts). */
export const RESERVATION_EVENT = "reservation";

type ReservationHandler = (event: LiveEvent) => void;

/** The screens that read a reservation of their own; null outside the
 *  provider. */
const ReservationEventsContext = createContext<Set<ReservationHandler> | null>(
  null,
);

/**
 * The tab's one reservation listener, mounted once inside the Realtime
 * provider. When the server says a reservation changed, or after the channel
 * was away (`resync`), the kept lists (Bookings, Home's badges) are dropped
 * once, so every mounted reader asks again and a later one does not paint the
 * old answer; then each screen with a read of its own hears the event.
 */
export function ReservationEventsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [handlers] = useState(() => new Set<ReservationHandler>());
  useLiveEvent(RESERVATION_EVENT, (event) => {
    invalidateCached(RESERVATIONS_KEY);
    invalidateCached(LIVE_RESERVATIONS_KEY);
    for (const handler of [...handlers]) handler(event);
  });
  return createElement(
    ReservationEventsContext.Provider,
    { value: handlers },
    children,
  );
}

/**
 * Hear a reservation change on a screen with a read of its own (the
 * reservation page). It joins the tab's one listener and never adds another;
 * the kept lists are already dropped by then. Outside the provider, with the
 * flag off or signed out, nothing is ever heard.
 */
export function useReservationEvents(onEvent: ReservationHandler): void {
  const handlers = useContext(ReservationEventsContext);
  // The latest handler, so an inline arrow does not re-register every render.
  const latest = useRef(onEvent);
  useEffect(() => {
    latest.current = onEvent;
  }, [onEvent]);
  useEffect(() => {
    if (!handlers) return;
    const handler: ReservationHandler = (event) => latest.current(event);
    handlers.add(handler);
    return () => {
      handlers.delete(handler);
    };
  }, [handlers]);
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
  // Live: the tab's one listener drops this list (ReservationEventsProvider).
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
      const [day = "", time = ""] = whenLine(
        row.reserved_at,
        row.place?.timezone || null,
      ).split(" · ");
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

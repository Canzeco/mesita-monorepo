import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { useCapabilities, useGate } from "@/features/auth";
import { useLiveConnected } from "@/lib/realtime";

import { getPlan, getReservation, listReservations, type Reservation, type ReservationScope } from "./api";
import { awaitingPlace } from "./notes";
import { isOver, reservationStatus } from "./status";

// THE READS (the deleted web guest app's MeLists useReservations, useLiveReservations and
// useReservationById). Every key starts with "reservations", so the live
// listener (live.ts) and a write's invalidate reach all of them at once.

/** What one half's read brings at most; the EF has no next page. */
export const RESERVATIONS_PAGE = 100;

/** While the place has not answered, how often a screen reads again when no
 *  live channel is open (MESITA-3619). */
const BOOKING_POLL_MS = 10_000;

export const reservationKeys = {
  all: ["reservations"] as const,
  half: (scope: ReservationScope) => ["reservations", scope] as const,
  one: (id: string) => ["reservations", "one", id] as const,
};

/** The guest's month and plan (MonthBar, Reserve). Every key starts with
 *  "guest-plan": a booking spends one, so it reads them all again. `session`
 *  is Checkout's return id. */
export const PLAN_KEY = ["guest-plan"] as const;
export function useGuestPlan(session: string | null = null) {
  return useQuery({
    queryKey: [...PLAN_KEY, session],
    queryFn: ({ signal }) => getPlan({ light: true, sessionId: session, signal }),
  });
}

/** One half of Tickets' reservations: RESERVATIONS_PAGE rows of the scope. */
export function useReservationHalf(scope: "upcoming" | "past", enabled = true) {
  return useQuery({
    queryKey: reservationKeys.half(scope),
    enabled,
    queryFn: ({ signal }) => listReservations({ scope, limit: RESERVATIONS_PAGE }, signal),
  });
}

/** The guest's upcoming tables at one place (the reserve screen's "your
 *  tables here"), read again every 10 s while one waits on the place and no
 *  live channel would say it. */
export function usePlaceTables(placeId: string) {
  const member = useGate().member;
  const live = useLiveConnected();
  const query = useQuery({
    queryKey: reservationKeys.half("upcoming"),
    enabled: member && placeId.length > 0,
    queryFn: ({ signal }) => listReservations({ scope: "upcoming", limit: RESERVATIONS_PAGE }, signal),
    refetchInterval: (q) =>
      !live && (q.state.data ?? []).some((r) => r.placeId === placeId && awaitingPlace(r, Date.now())) ? BOOKING_POLL_MS : false,
  });
  const rows = useMemo(() => (query.data ?? []).filter((r) => r.placeId === placeId), [query.data, placeId]);
  // The first read is still out (the web's `checking`, MESITA-6292): Reserve
  // waits, so a live table here is never missed. A disabled read (signed
  // out) is not loading.
  return { rows, query, loading: query.isLoading };
}

/** A live table as a card or the place screen shows it. */
export type LiveTable = { id: string; when: string; timezone: string | null; confirmed: boolean; label: string };

/** The guest's live table at each place (one per place, MESITA-3640; the
 *  soonest, were there ever two), never one that is over, by place id: Home's cards wear it, the place screen draws its row. Signed
 *  out, nothing. */
export function useLiveTables(): ReadonlyMap<string, LiveTable> {
  const member = useGate().member;
  // MESITA-7700: Reservations off, no card and no place wears a table.
  const on = useCapabilities().reservations;
  const query = useQuery({
    queryKey: reservationKeys.half("upcoming"),
    enabled: member && on,
    staleTime: 60_000,
    queryFn: ({ signal }) => listReservations({ scope: "upcoming", limit: RESERVATIONS_PAGE }, signal),
  });
  // Each status is read at the moment the list landed; the next read moves it.
  const { data, dataUpdatedAt } = query;
  return useMemo(() => {
    const byPlace = new Map<string, LiveTable>();
    if (!on) return byPlace;
    for (const row of data ?? []) {
      if (!row.placeId) continue;
      const first = byPlace.get(row.placeId);
      if (first && Date.parse(first.when) <= Date.parse(row.when)) continue;
      const status = reservationStatus(row, dataUpdatedAt);
      if (isOver(status.key)) continue;
      byPlace.set(row.placeId, { id: row.id, when: row.when, timezone: row.timezone, confirmed: status.key === "confirmed", label: status.label });
    }
    return byPlace;
  }, [data, dataUpdatedAt, on]);
}

/** WHERE A RESERVE BUTTON GOES (Pato, MESITA-7157): with a live table at the
 *  place it is a shortcut to that table's ticket, else the Reserve page. */
export function reserveHref(live: ReadonlyMap<string, LiveTable>, placeId: string) {
  const table = live.get(placeId);
  return table
    ? { pathname: "/reservations/[id]" as const, params: { id: table.id } }
    : { pathname: "/reserve/[placeId]" as const, params: { placeId } };
}

/** One reservation by id, read again every 10 s while it waits on the place
 *  and no live channel is open. A failed re-read keeps the row on screen. */
export function useReservation(id: string) {
  const live = useLiveConnected();
  return useQuery<Reservation | null>({
    queryKey: reservationKeys.one(id),
    enabled: id.length > 0,
    queryFn: ({ signal }) => getReservation(id, signal),
    refetchInterval: (q) => (!live && q.state.data && awaitingPlace(q.state.data, Date.now()) ? BOOKING_POLL_MS : false),
  });
}

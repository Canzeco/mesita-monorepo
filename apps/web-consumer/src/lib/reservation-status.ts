// A RESERVATION'S ONE STATUS, FROM THE CATALOG (MESITA-5580; Pato,
// 2026-12-04, Genesis points 17 and 34: one catalog, and Pending apart from
// Calling). The row and the page wear the server's `ticket_status`
// (consumer-reservations-list, MESITA-5546), one of the catalog's seven:
//
//   Pending    amber  requested; no call on the line
//   Calling    blue   an agent is on the phone with the place now
//   Confirmed  green  the place accepted
//   Declined   red    the place said no
//   Cancelled  grey   the guest cancelled, or the place cancelled the table
//   Expired    grey   nobody answered in time, or its time came unbooked
//   Completed  green  its time passed after confirmation
//
// This file defines none of those words or colours: they are read from
// packages/place-profile/src/lib/ticket-catalog.ts. An answer from before
// MESITA-5546 carries no `ticket_status`; the catalog's own mapper reads the
// row then. What the status does not say (the place offered other times, a
// table being moved, who cancelled) is the note under the booking
// (lib/reservations-adapter.ts), never a status of its own.
//
// Pure and React-free: the phone app's twin is features/reservations/status.ts.

import {
  canMove,
  reservationTicketStatus,
  ticketStatus,
  type TicketStatusKey,
} from "@mesita/place-profile/lib/ticket-catalog";

import { catalogStatus, statusFrom, type TicketStatus } from "@/lib/ticket-status";

export type ReservationStatusKey = TicketStatusKey<"reservation">;

/** The fields a status reads; the list EF returns them all. */
export type ReservationStatusFacts = {
  state: string;
  reserved_at: string;
  ticket_status?: string | null;
  /** An open counter-offer keeps a pending table waiting past its time
   *  (MESITA-5917): the list answers the instant it stops. */
  pending_until?: string | null;
  attempts_state?: string | null;
  alternatives?: unknown[] | null;
  change_state?: string | null;
  change_expires_at?: string | null;
};

/** The reservation's one status at this instant. The server's answer is kept
 *  while the catalog still lets it stand; the two moves only the clock makes
 *  (a pending table whose time came is Expired, a confirmed one is Completed
 *  four hours after its time) are read again here by the catalog's mapper,
 *  so a list left open, or read from the cache, never shows a status its
 *  time has ended. */
export function reservationStatus(r: ReservationStatusFacts, nowMs: number = Date.now()): TicketStatus<"reservation"> {
  const mapped = (): ReservationStatusKey =>
    reservationTicketStatus(
      { status: r.state, attempts_state: r.attempts_state, reserved_at: r.reserved_at, pending_until: r.pending_until },
      nowMs,
    ) ??
    "pending";
  const status = statusFrom("reservation", r.ticket_status, mapped);
  const now = mapped();
  // Only forward, along a move the catalog allows, and only into a final
  // status: the clock ends a ticket, it never reopens one.
  if (now !== status.key && ticketStatus("reservation", now)?.final && canMove("reservation", status.key, now)) {
    return catalogStatus("reservation", now);
  }
  return status;
}

/** The happy path, in the catalog's order: the detail page draws it as a
 *  stepper, each step under the catalog's own label. */
export const RESERVATION_FLOW: readonly ReservationStatusKey[] = ["pending", "calling", "confirmed", "completed"];

/** Still waiting for the place: the answer arrives server-side. */
export function isAwaitingPlace(key: ReservationStatusKey): boolean {
  return key === "pending" || key === "calling";
}

/** Nothing more happens to it: the catalog's final flag. */
export function isOver(key: ReservationStatusKey): boolean {
  return ticketStatus("reservation", key)?.final === true;
}

/** The place's offer waits on the guest: other times are on the ticket and no
 *  call is running (a1 writes them during the call). */
export function offerWaits(r: ReservationStatusFacts): boolean {
  return r.state === "pending" && (r.alternatives?.length ?? 0) > 0 && r.attempts_state !== "running";
}

/** A change the place asked for on a confirmed table, still open. */
export function changeWaits(r: ReservationStatusFacts, nowMs: number): boolean {
  if (r.state !== "confirmed" || r.change_state !== "proposed") return false;
  const exp = r.change_expires_at ? Date.parse(r.change_expires_at) : NaN;
  return Number.isFinite(exp) && exp > nowMs;
}

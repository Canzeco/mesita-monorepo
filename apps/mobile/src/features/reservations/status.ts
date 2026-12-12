import { catalogStatus, statusFrom, type CatalogTicketStatus } from "@/lib/ticket-status";
import { canMove, reservationTicketStatus, ticketStatus, type TicketStatusKey } from "@/generated/shared/lib/ticket-catalog";

// A RESERVATION'S ONE STATUS, FROM THE CATALOG (MESITA-5580), the web's
// lib/reservation-status.ts: the server's `ticket_status`, one of the shared
// ticket catalog's seven: Pending (amber) · Calling (blue) · Confirmed
// (green) · Declined (red) · Cancelled · Expired (grey) · Completed (green).
// This file defines no status word and no colour. An answer from before the
// server sent `ticket_status` is read by the catalog's own mapper.

export type ReservationStatusKey = TicketStatusKey<"reservation">;

export type StatusFacts = {
  state: string;
  when: string;
  ticketStatus: string | null;
  attemptsState: string | null;
  /** An open counter-offer keeps a pending table waiting past its time
   *  (MESITA-5917): the list answers the instant it stops. */
  pendingUntil?: string | null;
};

/** Still live and ahead of us: the guest can move or cancel it. */
export function isLive(r: Pick<StatusFacts, "state" | "when">, nowMs: number): boolean {
  const at = Date.parse(r.when);
  return (r.state === "pending" || r.state === "confirmed") && Number.isFinite(at) && at >= nowMs;
}

/** The guest may still cancel it (MESITA-5917, the web's canCancel): live
 *  and ahead of us, or pending on an open counter-offer before its deadline,
 *  while the place still holds the times it offered. */
export function canCancel(r: Pick<StatusFacts, "state" | "when" | "pendingUntil">, nowMs: number): boolean {
  const until = r.state === "pending" && r.pendingUntil ? Date.parse(r.pendingUntil) : NaN;
  return isLive(r, nowMs) || (Number.isFinite(until) && until >= nowMs);
}

/** Nothing more happens to it: the catalog's final flag (the web's isOver).
 *  Tickets files a table under Earlier by this, never by its colour: Completed is green and Declined red, and both are over. */
export function isOver(key: ReservationStatusKey): boolean {
  return ticketStatus("reservation", key)?.final === true;
}

/** The header's steps in the catalog's words, and the current one from 1: the
 *  happy path while it can still be reached; one that ended early shows the
 *  steps it took, then how it ended. */
export function stepsFor(r: { callAttempts: number; confirmedAt: string | null }, key: ReservationStatusKey): { names: string[]; at: number } {
  const word = (k: ReservationStatusKey) => catalogStatus("reservation", k).label;
  const path: ReservationStatusKey[] = ["pending", "calling", "confirmed", "completed"];
  const on = path.indexOf(key);
  if (on >= 0) return { names: path.map(word), at: on + 1 };
  const took = path.slice(0, r.confirmedAt ? 3 : r.callAttempts > 0 ? 2 : 1);
  return { names: [...took, key].map(word), at: took.length + 1 };
}

/** The reservation's one status at this instant (the web's
 *  reservationStatus). The server's answer is kept while the catalog still
 *  lets it stand; the two moves only the clock makes (a pending table whose
 *  time came is Expired, a confirmed one Completed four hours after its
 *  time) are read again by the catalog's mapper, forward only and only into
 *  a final status. */
export function reservationStatus(r: StatusFacts, nowMs: number): CatalogTicketStatus<"reservation"> {
  const mapped = (): ReservationStatusKey =>
    reservationTicketStatus(
      { status: r.state, attempts_state: r.attemptsState, reserved_at: r.when, pending_until: r.pendingUntil },
      nowMs,
    ) ?? "pending";
  const status = statusFrom("reservation", r.ticketStatus, mapped);
  const now = mapped();
  if (now !== status.key && ticketStatus("reservation", now)?.final && canMove("reservation", status.key, now)) {
    return catalogStatus("reservation", now);
  }
  return status;
}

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
};

/** Still live and ahead of us: the guest can move or cancel it. */
export function isLive(r: Pick<StatusFacts, "state" | "when">, nowMs: number): boolean {
  const at = Date.parse(r.when);
  return (r.state === "pending" || r.state === "confirmed") && Number.isFinite(at) && at >= nowMs;
}

/** Nothing more happens to it: the catalog's final flag (the web's isOver).
 *  The list files a table under Past and dims its row by this, never by its
 *  colour: Completed is green and Declined red, and both are over. */
export function isOver(key: ReservationStatusKey): boolean {
  return ticketStatus("reservation", key)?.final === true;
}

/** The happy path, in the catalog's order (the web's RESERVATION_FLOW): the
 *  detail ticket draws it as a stepper, each step under the catalog's label. */
export const RESERVATION_FLOW: readonly ReservationStatusKey[] = ["pending", "calling", "confirmed", "completed"];

/** A step's word: the catalog's label. */
export function stepLabel(key: ReservationStatusKey): string {
  return catalogStatus("reservation", key).label;
}

/** The reservation's one status at this instant (the web's
 *  reservationStatus). The server's answer is kept while the catalog still
 *  lets it stand; the two moves only the clock makes (a pending table whose
 *  time came is Expired, a confirmed one Completed four hours after its
 *  time) are read again by the catalog's mapper, forward only and only into
 *  a final status. */
export function reservationStatus(r: StatusFacts, nowMs: number): CatalogTicketStatus<"reservation"> {
  const mapped = (): ReservationStatusKey =>
    reservationTicketStatus({ status: r.state, attempts_state: r.attemptsState, reserved_at: r.when }, nowMs) ?? "pending";
  const status = statusFrom("reservation", r.ticketStatus, mapped);
  const now = mapped();
  if (now !== status.key && ticketStatus("reservation", now)?.final && canMove("reservation", status.key, now)) {
    return catalogStatus("reservation", now);
  }
  return status;
}

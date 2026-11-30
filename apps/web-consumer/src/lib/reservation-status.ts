// A RESERVATION'S ONE STATUS (Pato, 2026-11-30, MESITA-5282: "reservations is
// super complex, so think deeply about it"). The guest can be in about sixteen
// situations (Notion Docs › Tickets › Reservation); the row and the page say
// each in one word and one of the four ticket colours (lib/ticket-status.ts):
//
//   Booking          amber  Mesita is calling, or will call, the place
//   Moving           amber  a confirmed table being moved; the old one holds
//   Your turn        amber  the place offered other times, or asked to change
//                           a confirmed table: the guest must answer
//   Confirmed        green  the table is yours
//   Passed           grey   its time is gone
//   Cancelled        grey   the guest cancelled
//   Place cancelled  grey   the place cancelled (cancelled_by = business)
//   Place said no    grey   declined
//   No answer        grey   the place never picked up (unreachable)
//   Not booked       grey   any other ending: unclear call, offer not picked,
//                           its time came before a table was booked
//
// Pure and React-free: the phone app's twin is features/reservations/status.ts.

import type { TicketStatus } from "@/lib/ticket-status";

/** The fields a status reads; the list EF returns them all. */
export type ReservationStatusFacts = {
  state: string;
  reserved_at: string;
  attempts_state?: string | null;
  alternatives?: unknown[] | null;
  change_state?: string | null;
  change_expires_at?: string | null;
  cancelled_by?: string | null;
  modification_of?: string | null;
};

/** Mirrors PASSED_GRACE_MS in the reservation EFs: you're still at the table. */
const PASSED_GRACE_MS = 4 * 3600_000;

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

export function reservationStatus(r: ReservationStatusFacts, nowMs: number = Date.now()): TicketStatus {
  const at = Date.parse(r.reserved_at);
  switch (r.state) {
    case "cancelled":
      return r.cancelled_by === "business"
        ? { label: "Place cancelled", tone: "grey" }
        : { label: "Cancelled", tone: "grey" };
    case "declined":
      return { label: "Place said no", tone: "grey" };
    case "unreachable":
      return { label: "No answer", tone: "grey" };
    case "unresolved":
      return { label: "Not booked", tone: "grey" };
    case "confirmed":
      if (Number.isFinite(at) && at < nowMs - PASSED_GRACE_MS) return { label: "Passed", tone: "grey" };
      if (changeWaits(r, nowMs)) return { label: "Your turn", tone: "amber" };
      return { label: "Confirmed", tone: "green" };
    default:
      // Nothing rings after the table's time: a booking still open then is
      // over for the guest, whatever the server writes later.
      if (Number.isFinite(at) && at < nowMs) return { label: "Not booked", tone: "grey" };
      if (offerWaits(r)) return { label: "Your turn", tone: "amber" };
      if (r.modification_of) return { label: "Moving", tone: "amber" };
      return { label: "Booking", tone: "amber" };
  }
}

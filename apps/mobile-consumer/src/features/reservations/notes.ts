import type { Reservation } from "./api";
import { isOver, reservationStatus } from "./status";
import { whenLine } from "./when";

// THE NOTE UNDER A BOOKING, AND WHAT THE GUEST MAY STILL DO (the web's
// lib/reservations-adapter.ts toReservationItem): the one sentence the status
// does not say (when Mesita calls next, a table being moved, the place's
// terms, who cancelled, why it ended), and whether Reschedule and Cancel are
// offered. Both are read from the reservation the server sent; this decides
// no status (status.ts reads the catalog).

/** A `bookings.note.*` catalog key and its values: the screen reads it with t(). */
export type ReservationNote = { key: string; values?: Record<string, string> };

const note = (key: string, values?: Record<string, string>): ReservationNote => ({
  key: `bookings.note.${key}`,
  ...(values ? { values } : {}),
});

/** The place offered other times and the call that brought them is over. */
export function offerWaits(r: Reservation): boolean {
  return r.state === "pending" && r.alternatives.length > 0 && r.attemptsState !== "running";
}

/** A change the place asked for on a confirmed table, still open. */
export function changeWaits(r: Reservation, nowMs: number): boolean {
  if (r.state !== "confirmed" || r.changeState !== "proposed") return false;
  const exp = r.changeExpiresAt ? Date.parse(r.changeExpiresAt) : NaN;
  return Number.isFinite(exp) && exp > nowMs && Boolean(r.changeReservedAt || r.changePartySize);
}

/** The one sentence under the status, or null. */
export function reservationNote(r: Reservation, nowMs: number): ReservationNote | null {
  if (offerWaits(r) && r.alternatives.length > 0) return note("offered");
  if (changeWaits(r, nowMs)) return note("changeAsked");
  const tz = r.timezone;
  switch (reservationStatus(r, nowMs).key) {
    case "pending": {
      // A retry after no answer, an outage or the place's daily call cap
      // (MESITA-5009), on the place's clock.
      if (r.callAttempts > 0 && r.attemptsState === "scheduled") {
        const when = r.nextAttemptAt ? whenLine(r.nextAttemptAt, tz) : "";
        return when ? note("retryAt", { when }) : note("retrySoon");
      }
      if (r.modificationOf) return note("asking");
      // The first call waits until the place opens (MESITA-3626).
      const at = r.attemptsState === "scheduled" && r.nextAttemptAt ? Date.parse(r.nextAttemptAt) : NaN;
      if (Number.isFinite(at) && at > nowMs + 60_000) return note("callsAt", { when: whenLine(r.nextAttemptAt ?? "", tz) });
      if (r.callAttempts > 0) return note("working");
      return note("aboutToCall");
    }
    case "calling":
      return r.modificationOf ? note("callingMove") : note("calling");
    case "confirmed": {
      // The terms the place set and Mesita accepted (MESITA-4076); none, no note.
      const terms = (r.confirmedTerms ?? "").trim().replace(/[.\s]+$/, "");
      return terms ? note("terms", { terms }) : null;
    }
    case "cancelled":
      return r.cancelledBy === "business" ? note("placeCancelled") : null;
    case "declined":
      return note("declined");
    case "expired":
      if (r.state === "unreachable") return note("unreachable");
      if (r.state === "unresolved") return note("unresolved");
      return note("timeCame");
    default:
      return null;
  }
}

/** Still the guest's to move: not over and its time not passed; the server
 *  refuses both after, with no grace (MESITA-4139). */
export function canRescheduleNow(r: Reservation, nowMs: number): boolean {
  return !isOver(reservationStatus(r, nowMs).key) && !(Date.parse(r.when) < nowMs);
}

/** Still the guest's to cancel: an open counter-offer may be cancelled until
 *  its deadline (MESITA-5917). */
export function canCancelNow(r: Reservation, nowMs: number): boolean {
  return !isOver(reservationStatus(r, nowMs).key) && !(Date.parse(r.pendingUntil ?? r.when) < nowMs);
}

/** The place has not answered yet: the page reads it again every 10 s. */
export function awaitingPlace(r: Reservation, nowMs: number): boolean {
  const key = reservationStatus(r, nowMs).key;
  return key === "pending" || key === "calling";
}

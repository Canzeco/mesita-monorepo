import type { Reservation } from "./api";
import { isOver, reservationStatus } from "./status";
import { momentLine, whenLine } from "./when";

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
      // With the terms the place set and Mesita accepted (MESITA-4076).
      const terms = (r.confirmedTerms ?? "").trim().replace(/[.\s]+$/, "");
      return terms ? note("terms", { terms }) : note("booked");
    }
    case "cancelled":
      return r.cancelledBy === "business" ? note("placeCancelled") : r.cancelledBy === "consumer" ? note("youCancelled") : null;
    case "declined":
      return note("declined");
    case "expired":
      if (r.state === "unreachable") return note("unreachable");
      if (r.state === "unresolved") return note("unresolved");
      return note("timeCame");
    case "completed":
      return note("completed");
  }
}

export type ReservationEvent = { key: string; values?: Record<string, string | number>; when?: string | null; /** Still to come, with no time to name. */ waiting?: boolean; state?: "done" | "next" | "bad" };

/** WHAT HAPPENED, oldest first, from what the server sent: when it was asked,
 *  confirmed and cancelled, and the next call. A past call has no time here,
 *  so none is given. */
export function reservationEvents(r: Reservation, nowMs: number): ReservationEvent[] {
  const ev = (key: string, more: Omit<ReservationEvent, "key"> = {}): ReservationEvent => ({ key: `bookings.event.${key}`, ...more });
  const at = (iso: string | null) => momentLine(iso, r.timezone, nowMs);
  const key = reservationStatus(r, nowMs).key;
  const asked = ev("asked", { when: at(r.askedAt) });
  const called = r.callAttempts > 0 ? [ev("called", { values: { count: r.callAttempts } })] : [];
  const yes = r.confirmedAt ? [ev("saidYes", { when: at(r.confirmedAt) })] : [];
  switch (key) {
    case "pending": {
      const move = r.modificationOf ? [ev("askedMove")] : [];
      if (offerWaits(r)) return [asked, ...move, ev("offered"), ev("youPick", { waiting: true, state: "next" })];
      const next = r.attemptsState === "scheduled" && r.nextAttemptAt && Date.parse(r.nextAttemptAt) > nowMs ? at(r.nextAttemptAt) : null;
      return [asked, ...move, ...called, ev(r.callAttempts > 0 ? "callAgain" : "call", { when: next, waiting: true, state: "next" })];
    }
    case "calling":
      return [asked, ...(r.modificationOf ? [ev("askedMove")] : []), ev("calling"), ev("theyAnswer", { waiting: true, state: "next" })];
    case "confirmed":
      return [
        asked,
        ...yes,
        ...(changeWaits(r, nowMs) ? [ev("askChange"), ev("youAnswer", { when: at(r.changeExpiresAt), state: "next" })] : []),
        ev("table", { when: at(r.when), state: Date.parse(r.when) > nowMs ? "next" : "done" }),
      ];
    case "completed":
      return [asked, ...yes, ev("table", { when: at(r.when) })];
    case "cancelled":
      return [asked, ...yes, ev(r.cancelledBy === "business" ? "placeCancelled" : r.cancelledBy === "consumer" ? "youCancelled" : "cancelled", { when: at(r.cancelledAt) })];
    case "declined":
      return [asked, ...called, ev("saidNo", { state: "bad" })];
    case "expired":
      return [asked, ...called, r.state === "unreachable" ? ev("noAnswer", { state: "bad" }) : r.state === "unresolved" ? ev("noTable", { state: "bad" }) : ev("timeCame", { when: at(r.when) })];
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

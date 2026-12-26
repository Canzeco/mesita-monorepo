import type { Reservation } from "./api";
import { isOver, reservationStatus } from "./status";
import { momentLine, whenLine } from "./when";

// THE NOTE UNDER A BOOKING, AND WHAT THE GUEST MAY STILL DO:
// the one sentence the status
// does not say (when Mesita calls next, a table being moved, the place's
// terms, who cancelled, why it ended), and whether Reschedule and Cancel are
// offered. Both are read from the reservation the server sent; this decides
// no status (status.ts reads the catalog).

/** A `bookings.note.*` catalog key and its values: the screen reads it with t(). */
type ReservationNote = { key: string; values?: Record<string, string> };

const note = (key: string, values?: Record<string, string>): ReservationNote => ({
  key: `bookings.note.${key}`,
  ...(values ? { values } : {}),
});

/** Why a table was not booked, in the server's words (MESITA-7176): one
 *  sentence each under `bookings.note.end`. A reason this build does not know
 *  reads the plain note. */
const END_REASONS = new Set(["no_number", "test_no_phone", "closed", "our_side", "out_of_time", "no_answer", "nobody_books", "wrong_number", "unread", "offer_unanswered", "offer_gone"]);

/** The ends where no call was made, so What happened never claims one. */
const NO_CALL = new Set(["no_number", "test_no_phone", "closed"]);

function endNote(r: Reservation, plain: string): ReservationNote {
  return note(r.endReason && END_REASONS.has(r.endReason) ? `end.${r.endReason}` : plain);
}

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
  if (offerWaits(r)) return note("offered");
  const tz = r.timezone;
  switch (reservationStatus(r, nowMs).key) {
    case "pending": {
      // A retry after no answer, an outage or the place's daily call cap
      // (MESITA-5009), on the place's clock.
      if (r.callAttempts > 0 && r.attemptsState === "scheduled") {
        const when = momentLine(r.nextAttemptAt, tz, nowMs);
        return when ? note("retryAt", { when }) : note("retrySoon");
      }
      if (r.modificationOf) return note("asking");
      // The first call waits until the place opens (MESITA-3626).
      const at = r.attemptsState === "scheduled" && r.nextAttemptAt ? Date.parse(r.nextAttemptAt) : NaN;
      if (Number.isFinite(at) && at > nowMs + 60_000) return note("callsAt", { when: momentLine(r.nextAttemptAt, tz, nowMs) ?? "" });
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
      // Every call went unanswered: nobody cancelled it (MESITA-7159).
      if (r.state === "unreachable") return endNote(r, "unreachable");
      // A table the place agreed to is owed the news; a request is not.
      return r.cancelledBy === "business" ? note("placeCancelled") : r.cancelledBy === "consumer" ? note(r.confirmedAt ? "youCancelledTold" : "youCancelled") : null;
    case "declined":
      return note("declined");
    case "expired":
      if (r.state === "unresolved") return endNote(r, "unresolved");
      return note("timeCame");
    case "completed":
      return note("completed");
  }
}

type ReservationEvent = { key: string; values?: Record<string, string | number>; when?: string | null; /** Still to come, with no time to name: the key of what it says. */ waiting?: string; state?: "done" | "next" | "bad" };

/** WHAT HAPPENED, oldest first, from what the server sent: when it was asked,
 *  confirmed and cancelled, and the next call. A past call has no time here,
 *  so none is given. */
export function reservationEvents(r: Reservation, nowMs: number): ReservationEvent[] {
  const ev = (key: string, more: Omit<ReservationEvent, "key"> = {}): ReservationEvent => ({ key: `bookings.event.${key}`, ...more });
  const at = (iso: string | null) => momentLine(iso, r.timezone, nowMs);
  const key = reservationStatus(r, nowMs).key;
  const asked = ev("asked", { when: at(r.askedAt) });
  const called = r.callAttempts > 1 ? [ev("called", { values: { count: r.callAttempts } })] : [];
  // An ended ticket names even one call; no answer names its own.
  const ended = r.endReason && NO_CALL.has(r.endReason) ? [ev("noCall")] : r.callAttempts > 0 ? [ev("called", { values: { count: r.callAttempts } })] : [];
  const missed = r.callAttempts > 0 ? [...called, ev("noAnswer")] : [];
  const yes = r.confirmedAt ? [ev("saidYes", { when: at(r.confirmedAt) })] : [];
  const table = (state: ReservationEvent["state"]) => ev("table", { when: whenLine(r.when, r.timezone) || null, state });
  switch (key) {
    case "pending": {
      const move = r.modificationOf ? [ev("askedMove")] : [];
      const next = r.attemptsState === "scheduled" && r.nextAttemptAt && Date.parse(r.nextAttemptAt) > nowMs ? at(r.nextAttemptAt) : null;
      return [asked, ...move, ...missed, ev(r.callAttempts > 0 ? "callAgain" : "call", { when: next, waiting: "tickets.look.waiting", state: "next" })];
    }
    case "calling":
      return [asked, ...(r.modificationOf ? [ev("askedMove")] : []), ev("calling"), ev("theyAnswer", { waiting: "bookings.event.inAMinute", state: "next" })];
    case "confirmed":
      return [asked, ...(r.modificationOf || r.callAttempts < 1 ? [] : [ev("called", { values: { count: r.callAttempts } })]), ...yes, table(Date.parse(r.when) > nowMs ? "next" : "done")];
    case "completed":
      return [...yes, table("done")];
    case "cancelled":
      if (r.state === "unreachable") return [asked, ...ended, ev(r.endReason === "nobody_books" ? "nobodyBooks" : "noAnswer")];
      return [asked, ...yes, ev(r.cancelledBy === "business" ? "placeCancelled" : r.cancelledBy === "consumer" ? "youCancelled" : "cancelled", { when: at(r.cancelledAt) })];
    case "declined":
      return [asked, ev("saidNo", { state: "bad" })];
    case "expired":
      return [asked, ...ended, r.state === "unresolved" ? ev("noTable", { state: "bad" }) : ev("timeCame", { when: at(r.when) })];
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

/** A booking's reference as it is shown: "1234 5678". */
export const referenceLabel = (code: string): string => code.replace(/^(\d{4})(\d{4})$/, "$1 $2");

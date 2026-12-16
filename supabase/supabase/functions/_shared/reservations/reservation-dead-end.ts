// A reservation always moves (MESITA-3619): every booking dead end ENDS the
// ticket and TELLS the guest. Before this, a run that could not go on parked
// attempts_state='error' and left the ticket 'pending' — the guest watched
// "Booking" until the 4 h expiry buried it, and nobody told them.
//
//   dead end      outcome      when
//   ────────────  ───────────  ─────────────────────────────────────────────
//   no_number     unresolved   the place has no number we can dial
//   test_no_phone unresolved   test mode, with no guest phone and no test number
//   no_line       unresolved   our calling line stayed unusable (outage clock spent)
//   outage        unresolved   ElevenLabs stayed down (outage clock spent)
//   no_key        unresolved   the calling key is missing
//   crash         unresolved   the run crashed
//   expired       unresolved   the reserved time passed while still Booking
//   closed        unresolved   Reservations is off for this place (MESITA-5009:
//                              a closed place is called anyway)
//   no_answer     unreachable  every attempt rang out (the ladder ran dry)
//   offer_unanswered unresolved the guest never picked one of the place's
//                              options in time; the place is released too
//                              (reservation-negotiation.ts, MESITA-3630)
//
// One patch for all of them, so "ended" means the same thing everywhere: a
// terminal state, nothing left scheduled for the place. The guest call is
// one rule for every end without a table (MESITA-5920): a guest who chose
// "Reservation not possible · App + call" (consumer_notify = call) is owed
// a2's `not_booked` call, whatever ended it — a call's result
// (reservation-call-outcome.ts), the sweep's give-up line, a lapsed offer,
// or the launch's dead ends. The Me › Notifications row is written only
// when the end actually landed — a run whose ticket moved on (reschedule,
// cancel) must not notify about it.

import type { ReservationOutcome } from "./reservation-notification.ts";
import type { EndReason } from "./reservation-shape.ts";
import { deferToCallableHour } from "./reservation-callback.ts";

export type DeadEnd =
  | "no_number"
  | "test_no_phone"
  | "no_line"
  | "outage"
  | "no_key"
  | "crash"
  | "expired"
  | "closed"
  | "no_answer"
  | "offer_unanswered";

/** What the guest is told about each dead end (MESITA-7176). */
const DEAD_END_REASON: Readonly<Record<DeadEnd, EndReason>> = {
  no_number: "no_number",
  test_no_phone: "test_no_phone",
  no_line: "our_side",
  outage: "our_side",
  no_key: "our_side",
  crash: "our_side",
  expired: "out_of_time",
  closed: "closed",
  no_answer: "no_answer",
  offer_unanswered: "offer_unanswered",
};

export function deadEndOutcome(d: DeadEnd): Extract<ReservationOutcome, "unreachable" | "unresolved"> {
  return d === "no_answer" ? "unreachable" : "unresolved";
}

// ── "If we can't book you: App + call me" (MESITA-4188, MESITA-5920) ────────
// An end without a table rings the guest who asked for a call: a2's
// `not_booked` call, inside the guest politeness window (09:00–22:00
// place-local; held to 09:00 outside it), never at or after the table's
// time. The app is told either way.

export const NOT_BOOKED_STATES: readonly string[] = [
  "declined",
  "unreachable",
  "unresolved",
];

/** What the not-booked call needs to know about the guest and the table. */
export type NotBookedGuest = {
  /** The ticket's consumer_notify: only `call` is rung. */
  consumerNotify: string | null | undefined;
  /** The place's zone, for the politeness window. */
  zone: string | null;
  /** The table's time; nothing is scheduled at or after it. */
  reservedAt: string | Date | null | undefined;
  now?: Date;
};

/**
 * The callback fields that schedule a2's `not_booked` call on a ticket that
 * ended in `state`, or null when none is owed: not an end without a table,
 * an app-only guest, or a call that could only ring at or after the table.
 * `deferred` says the call waits for 09:00 (the minute cron wakes it).
 */
export function notBookedCall(
  state: unknown,
  guest: NotBookedGuest,
  last: unknown,
): { patch: Record<string, unknown>; deferred: boolean } | null {
  if (typeof state !== "string" || !NOT_BOOKED_STATES.includes(state)) return null;
  if (guest.consumerNotify !== "call") return null;
  const now = guest.now ?? new Date();
  const { at, deferred } = deferToCallableHour(now, guest.zone);
  const reservedAt = guest.reservedAt ? new Date(guest.reservedAt) : null;
  if (reservedAt && !Number.isNaN(reservedAt.getTime()) && at.getTime() >= reservedAt.getTime()) {
    return null;
  }
  return {
    patch: {
      callback_state: "scheduled",
      callback_at: now.toISOString(),
      callback_next_attempt_at: at.toISOString(),
      // A new errand: the guest ladder starts over.
      callback_attempts: 0,
      last_call_state: `${typeof last === "string" ? last : state} — a2 tells the guest${
        deferred ? " at 09:00" : ""
      }`.slice(0, 200),
    },
    deferred,
  };
}

/** Dead ends where a guest call could not ring either: a2 dials with the
 *  same calling key. The app is the only way to tell them. */
const NO_GUEST_CALL: readonly DeadEnd[] = ["no_key"];

/** The ticket patch that ends a booking at a dead end. `extra` carries a
 *  leg's own additions (e.g. releasing the old hold after a failed
 *  modification). With `guest`, a guest who asked for a call gets a2's
 *  `not_booked` call scheduled (notBookedCall). */
export function deadEndPatch(
  d: DeadEnd,
  reason: string,
  extra: Record<string, unknown> = {},
  guest?: NotBookedGuest,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {
    state: deadEndOutcome(d),
    end_reason: DEAD_END_REASON[d],
    attempts_state: "exhausted",
    next_attempt_at: null,
    callback_state: "skipped",
    callback_next_attempt_at: null,
    ...extra,
    last_call_state: reason.slice(0, 200),
  };
  if (!guest || NO_GUEST_CALL.includes(d)) return patch;
  const call = notBookedCall(patch.state, guest, patch.last_call_state);
  return call ? { ...patch, ...call.patch } : patch;
}

export type DeadEndIo = {
  /** Writes the patch; true when it landed on the ticket. */
  write(patch: Record<string, unknown>): Promise<boolean>;
  /** Writes the guest's Me › Notifications row; never throws. */
  notify(outcome: ReservationOutcome): Promise<void>;
};

/** End the ticket, then tell the guest. Returns whether it ended. */
export async function endAtDeadEnd(
  io: DeadEndIo,
  d: DeadEnd,
  reason: string,
  extra: Record<string, unknown> = {},
  guest?: NotBookedGuest,
): Promise<boolean> {
  const landed = await io.write(deadEndPatch(d, reason, extra, guest));
  if (landed) await io.notify(deadEndOutcome(d));
  return landed;
}

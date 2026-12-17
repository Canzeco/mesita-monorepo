// The guest reschedules their own reservation: consumer-reservation-update's
// field checks, gates and reset to the start of the lifecycle (MESITA-5448).

import { json } from "../core/http.ts";
import type { OpenRequest } from "../core/request.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readTicket, writeReservation } from "./reservation-doc.ts";
import { type ReservationPatch, TIME_WINDOW_VALUES, type TimeWindowMinutes } from "./reservation-shape.ts";
import {
  isBeyondBookingHorizon,
  rescheduleStateAllowed,
  slotHasPassed,
} from "./reservation-bounds.ts";
import { DEFAULT_ZONE, zoneDay } from "../core/local-time.ts";
import { giveBackMove, takeMove } from "./reservation-cap.ts";
import { REMINDER_CLEAR } from "./reservation-reminder.ts";
import { freshPlaceRound } from "./reservation-negotiation.ts";
import { closeOpenChangePatch } from "./reservation-change.ts";
import { asLog, keepForNewRound } from "./call-log.ts";
import {
  RESERVATIONS_OFF_CODE,
  RESERVATIONS_OFF_MESSAGE,
  readReservable,
} from "./place-reservable.ts";
import {
  PLACE_CLOSED_CODE,
  PLACE_CLOSED_MESSAGE,
  slotInHours,
} from "./reservation-hours.ts";

export type RescheduleBody = {
  reservation_id?: string;
  reserved_at?: string;
  party_size?: number;
  notes?: string;
  /** How flexible the new time is (MESITA-7256): 0 | 30 | 60. */
  time_window_minutes?: number;
};

/** The owned ticket's columns a reschedule reads. */
export type RescheduleRow = {
  id: string;
  state: string;
  reserved_at: string;
  consumer_id: string;
  reference_code: string | null;
  reschedules_today: number | null;
  reschedules_day: string | null;
  modification_of: string | null;
  place_id: string;
  change_state: string | null;
  reported_verdict: string | null;
  reported_time: string | null;
  party_size: number | null;
  notes: string | null;
  time_window_minutes: number | null;
  /** A test ticket stays out of the month's count. */
  is_test: boolean | null;
  /** The booking calls so far: a reschedule keeps them (MESITA-5654). */
  attempts: unknown;
};

export const RESCHEDULE_COLUMNS =
  "id, state, reserved_at, consumer_id, reference_code, reschedules_today, reschedules_day, modification_of, place_id, change_state, reported_verdict, reported_time, party_size, notes, time_window_minutes, is_test, attempts";

const MAX_PARTY = 10; // Pato, MESITA-3613: "max party size must be 10"

/** The id and the requested changes, or a 400 Response. */
export function readRescheduleInput(body: RescheduleBody): { id: string; patch: ReservationPatch } | Response {
  const id = body.reservation_id;
  if (!id || typeof id !== "string") {
    return json({ ok: false, error: "reservation_id required" }, 400);
  }

  // ── Validate the requested changes ─────────────────────────────────────────
  const patch: ReservationPatch = {};
  if (body.reserved_at !== undefined) {
    const when = new Date(String(body.reserved_at));
    if (Number.isNaN(when.getTime())) {
      return json({ ok: false, error: "reserved_at must be an ISO instant" }, 400);
    }
    if (when.getTime() < Date.now()) {
      return json({ ok: false, error: "Pick a time in the future." }, 400);
    }
    patch.reserved_at = when.toISOString();
  }
  if (body.party_size !== undefined) {
    const n = Math.trunc(Number(body.party_size));
    if (!Number.isFinite(n) || n < 1 || n > MAX_PARTY) {
      return json({ ok: false, error: `party_size must be 1–${MAX_PARTY}` }, 400);
    }
    patch.party_size = n;
  }
  if (body.notes !== undefined) {
    patch.notes = String(body.notes).trim().slice(0, 500) || null;
  }
  if (body.time_window_minutes !== undefined) {
    if (!(TIME_WINDOW_VALUES as readonly unknown[]).includes(body.time_window_minutes)) {
      return json({ ok: false, error: `time_window_minutes must be one of ${TIME_WINDOW_VALUES.join(", ")}` }, 400);
    }
    patch.time_window_minutes = body.time_window_minutes as TimeWindowMinutes;
  }
  if (Object.keys(patch).length === 0) {
    return json({ ok: false, error: "Nothing to change." }, 400);
  }
  return { id, patch };
}

/** Gates the guest's own ticket, resets it to pending and rings the place again. */
export async function rescheduleReservation(
  ctx: OpenRequest,
  input: { id: string; patch: ReservationPatch },
  row: RescheduleRow,
): Promise<Response> {
  const { env, admin } = ctx;
  const { id, patch } = input;
  if (row.state === "cancelled") {
    return json({ ok: false, error: "This reservation is cancelled — book a new one." }, 409);
  }
  // A declined, unreachable or unresolved ticket must not come back to
  // pending through this door (MESITA-4139). The UI hides the button.
  if (!rescheduleStateAllowed(row.state)) {
    return json({ ok: false, error: "This reservation can no longer be changed — book a new one." }, 409);
  }
  if (slotHasPassed(row.reserved_at, Date.now())) {
    return json({ ok: false, error: "This reservation already happened." }, 409);
  }

  // ── The same change again ────────────────────────────────────────────────
  // A tap repeated after a lost answer: the ticket already says this, so it
  // neither counts twice nor rings twice (MESITA-7258).
  if (sameTerms(row, patch)) {
    return json({
      ok: true,
      updated: false,
      reservation_id: id,
      state: row.state,
      reference_code: row.reference_code ?? null,
      reserved_at: row.reserved_at,
      call_started: false,
    });
  }

  // ── New terms ring the place again: it must still take reservations ──────
  // (MESITA-3622) the switch on AND a number to call.
  const reservable = await readReservable(admin, row.place_id);
  if (reservable.error) return json({ ok: false, error: reservable.error }, 500);
  if (!reservable.reservable) {
    return json({ ok: false, code: RESERVATIONS_OFF_CODE, error: RESERVATIONS_OFF_MESSAGE }, 409);
  }

  // ── A new time must be inside the place's hours (MESITA-3953) ───────────
  // Only a time that moves is judged: a party-size change keeps a table the
  // guest already holds.
  if (
    typeof patch.reserved_at === "string" &&
    new Date(patch.reserved_at).getTime() !== new Date(row.reserved_at).getTime()
  ) {
    if (slotInHours(reservable.hours, reservable.zone, new Date(patch.reserved_at)) === false) {
      return json({ ok: false, code: PLACE_CLOSED_CODE, error: PLACE_CLOSED_MESSAGE }, 409);
    }
    if (isBeyondBookingHorizon(new Date(patch.reserved_at), new Date(), reservable.zone || DEFAULT_ZONE)) {
      return json({ ok: false, error: "Pick a time within the next month." }, 400);
    }
  }

  // ── The month (MESITA-7258): a change rings the place again, so it counts
  // as one of the guest's reservations. One that is not written does not.
  const take = row.is_test === true ? null : await takeMove(admin, row.consumer_id);
  if (take?.refusal) return take.refusal;

  // ── Back to the start of the lifecycle: the place must agree again ────────
  // The day rolls over at the place's midnight, not UTC's (18:00 in Mexico City).
  const todayStr = zoneDay(new Date(), reservable.zone || DEFAULT_ZONE);
  const giveBack = async () => {
    if (take?.ref) await giveBackMove(admin, row.consumer_id, take.ref);
  };
  let write: Awaited<ReturnType<typeof writeRescheduled>>;
  try {
    write = await writeRescheduled(admin, id, row, patch, todayStr);
  } catch (e) {
    await giveBack();
    throw e;
  }
  if (!write.ok) {
    await giveBack();
    return json({ ok: false, error: write.error }, write.status);
  }

  // Ask the place again. The engine acks early and runs the legs in the
  // background, updating this row as it goes.
  const fired = await invokeInternalCaller(
    env,
    "consumer-reservation-update",
    "internal-reservation-call-place",
    { reservation_id: id },
  );

  return json({
    ok: true,
    updated: true,
    reservation_id: id,
    state: "pending",
    reference_code: write.row.reference_code ?? null,
    reserved_at: (patch.reserved_at as string | undefined) ?? write.row.reserved_at,
    call_started: fired.ok,
  });
}

/**
 * The patch that puts the ticket back at the start of its lifecycle on the
 * guest's new terms (`terms`, already validated). Pure: built from the row as
 * it was read, so the write that carries it must be guarded on what it read
 * (writeRescheduled).
 *
 * A CONFIRMED ticket being moved is a MODIFICATION: the place holds a live
 * table, so a1 asks to MOVE it (and modification_of remembers the old slot so
 * a failed re-book still releases the hold — leg 5 via this door). run_id
 * rotation orphans any engine run mid-flight on the old terms.
 */
export function reschedulePatch(
  row: RescheduleRow,
  terms: ReservationPatch,
  usedToday: number,
  todayStr: string,
  now: Date = new Date(),
): ReservationPatch {
  return {
    ...terms,
    ...freshPlaceRound(),
    run_id: crypto.randomUUID(),
    claimed_at: null,
    reschedules_today: usedToday + 1,
    reschedules_day: todayStr,
    // A mid-call "yes" (reported, not yet flipped to confirmed) is a hold too:
    // the next call must MOVE that table, not book a second one (MESITA-4146).
    modification_of: row.state === "confirmed" || row.reported_verdict === "confirmed"
      ? (row.reported_time ?? row.reserved_at)
      : (row.modification_of ?? null),
    // The window is the one the guest picked with these terms (MESITA-7256). A
    // build that sends none asks the exact time: an old window must survive
    // neither a new time nor the move of a table the place already holds.
    ...(terms.time_window_minutes === undefined && (terms.reserved_at || row.state === "confirmed" || row.reported_verdict === "confirmed")
      ? { time_window_minutes: 0 as const }
      : {}),
    state: "pending",
    consumer_confirmed_at: null,
    confirmed_at: null,
    negotiation_rounds: 0,
    // The earlier booking calls stay in the log, closed and marked as an
    // earlier round; the new round's rows follow them (MESITA-5654). A lost
    // log is data loss: it is the record of what the place was already asked.
    attempts: keepForNewRound(asLog(row.attempts), now),
    // Queued like a new reservation (MESITA-3962): `scheduled` and due now,
    // so the minute cron places the call if the kick is lost. `idle` would
    // not do: the cron never wakes it, and a lost kick would leave the guest
    // on "Booking" until the table's time had passed.
    attempts_state: "scheduled",
    next_attempt_at: now.toISOString(),
    callback_state: "none",
    callback_attempts: 0,
    callback_next_attempt_at: null,
    callback_conversation_id: null,
    callback_at: null,
    ...REMINDER_CLEAR,
    // freshPlaceRound clears any stale parked retry; next_attempt_at above
    // is this run's own.
    last_conversation_id: null,
    last_called_at: null,
    last_call_state: "rescheduled by the guest — calling the place again",
    // An open place proposal must not survive: Accept would move the table
    // back with no call (MESITA-4140).
    ...closeOpenChangePatch(row.change_state, now),
  };
}

/** The ticket already holds everything the guest asks for. */
export function sameTerms(row: RescheduleRow, terms: ReservationPatch): boolean {
  return (typeof terms.reserved_at !== "string" || Date.parse(terms.reserved_at) === Date.parse(row.reserved_at)) &&
    (terms.party_size === undefined || terms.party_size === row.party_size) &&
    (terms.notes === undefined || (terms.notes ?? null) === (row.notes ?? null)) &&
    (terms.time_window_minutes === undefined || terms.time_window_minutes === row.time_window_minutes);
}

/** The reschedules this ticket already used on `todayStr` (the place-local day). */
function reschedulesUsed(row: RescheduleRow, todayStr: string): number {
  return row.reschedules_day === todayStr && typeof row.reschedules_today === "number"
    ? row.reschedules_today
    : 0;
}

/** How often a reschedule re-reads the ticket after a call result landed
 *  between its read and its write. */
const RESCHEDULE_TRIES = 3;

/**
 * Writes the reschedule under a compare-and-swap on what the patch was built
 * from: the booking log, the state (MESITA-5851) and the day's reschedule
 * count (MESITA-5890). A call result that lands between the read and the
 * write changes the log, the guard fails, and the ticket is read again and
 * the patch rebuilt from it, so that result stays in the log with its real
 * result instead of being closed as superseded. A second reschedule that
 * landed in between changes the count, so the re-read builds on it. A
 * ticket that moved out of the states a reschedule may take is refused as
 * the first read would have refused it.
 */
export async function writeRescheduled(
  admin: SupabaseClient,
  id: string,
  first: RescheduleRow,
  terms: ReservationPatch,
  todayStr: string,
): Promise<{ ok: true; row: RescheduleRow } | { ok: false; status: number; error: string }> {
  let row = first;
  for (let i = 0; i < RESCHEDULE_TRIES; i++) {
    const usedToday = reschedulesUsed(row, todayStr);
    const write = await writeReservation(admin, {
      mode: "update",
      id,
      patch: reschedulePatch(row, terms, usedToday, todayStr),
      guards: [
        { field: "attempts", op: "eq", v: row.attempts ?? null },
        { field: "state", op: "eq", v: row.state },
        // The count and its day as read: of two changes at once, the second
        // re-reads and builds on the first. The count alone repeats when a
        // stale day resets it (yesterday's 1 and today's first are both 1).
        { field: "reschedules_today", op: "eq", v: row.reschedules_today ?? 0 },
        { field: "reschedules_day", op: "eq", v: row.reschedules_day ?? null },
      ],
      select: "id",
    });
    if (write.ok) return { ok: true, row };
    if (write.code !== "PGRST116") return { ok: false, status: 500, error: write.error };
    const again = await readTicket<RescheduleRow>(admin, id, RESCHEDULE_COLUMNS);
    if (again.error) return { ok: false, status: 500, error: again.error };
    if (!again.row) return { ok: false, status: 404, error: "Reservation not found" };
    if (again.row.state === "cancelled" || !rescheduleStateAllowed(again.row.state)) {
      return { ok: false, status: 409, error: "This reservation can no longer be changed — book a new one." };
    }
    row = again.row;
  }
  return { ok: false, status: 409, error: "The reservation changed while it was being moved — try again." };
}

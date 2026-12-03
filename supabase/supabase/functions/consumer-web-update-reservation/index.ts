// Supabase Edge Function — consumer-web-update-reservation (product caller)
//
// The guest RESCHEDULES their own reservation from the app — new slot, party
// size, or note:
//
//   { reservation_id, reserved_at?: ISO, party_size?: number, notes?: string }
//
// New terms mean the place has to agree again, so this resets the ticket to
// the start of the lifecycle (back to `booking`) and re-fires the call engine:
// state → pending, the previous verdict/confirmation cleared, run state
// wiped, and negotiation_rounds back to 0 — an app reschedule is a deliberate
// human decision, so it earns a fresh pair of agent rounds rather than
// inheriting the cap burned by the last voice negotiation (decision, MESITA-775).
//
// Ownership is re-checked server-side. Cancelled or already-passed tickets
// can't be rescheduled — booking those again is a NEW reservation.
//
// A run mid-flight on the old terms writes nothing afterwards: run_id rotates
// here, every engine write is guarded by it, and a late call result finds no
// conversation id to land on (_shared/reservations/reservation-call-outcome.ts). The place
// leg starts fresh attempts (freshPlaceRound, MESITA-3630).
//
// Deploy: supabase functions deploy consumer-web-update-reservation

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { refuseOutsideTestPlace } from "../_shared/core/test-guest.ts";
import { invokeInternalCaller } from "../_shared/core/internal.ts";
import {
  type ReservationPatch,
  writeReservation,
} from "../_shared/reservations/reservation-doc.ts";
import {
  isBeyondBookingHorizon,
  rescheduleStateAllowed,
  slotHasPassed,
} from "../_shared/reservations/reservation-bounds.ts";
import { DEFAULT_ZONE } from "../_shared/core/local-time.ts";
import { loadReservationsConfig } from "../_shared/reservations/reservations-config.ts";
import { readOwnedTicket } from "../_shared/reservations/reservation-owned.ts";
import { REMINDER_CLEAR } from "../_shared/reservations/reservation-reminder.ts";
import { freshPlaceRound } from "../_shared/reservations/reservation-negotiation.ts";
import { closeOpenChangePatch } from "../_shared/reservations/reservation-change.ts";
import {
  RESERVATIONS_OFF_CODE,
  RESERVATIONS_OFF_MESSAGE,
  readReservable,
} from "../_shared/reservations/place-reservable.ts";
import {
  PLACE_CLOSED_CODE,
  PLACE_CLOSED_MESSAGE,
  slotInHours,
} from "../_shared/reservations/reservation-hours.ts";

type Body = {
  reservation_id?: string;
  reserved_at?: string;
  party_size?: number;
  notes?: string;
};

const MAX_PARTY = 10; // Pato, MESITA-3613: "max party size must be 10"

serveJson("consumer-web-update-reservation", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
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
  if (Object.keys(patch).length === 0) {
    return json({ ok: false, error: "Nothing to change." }, 400);
  }

  const { row, error: readErr } = await readOwnedTicket<{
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
  }>(
    admin,
    id,
    user.id,
    "id, state, reserved_at, consumer_id, reference_code, reschedules_today, reschedules_day, modification_of, place_id, change_state, reported_verdict, reported_time",
  );
  if (readErr) return json({ ok: false, error: readErr }, 500);
  if (!row) {
    return json({ ok: false, error: "Reservation not found" }, 404);
  }
  const testRefused = await refuseOutsideTestPlace(ctx, row.place_id);
  if (testRefused) return testRefused;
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

  // ── Reschedule cap (abuse guard, eng-review 2026-08-04) ───────────────────
  // Every reschedule resets call_attempts — i.e. buys fresh place calls — so
  // it is rate-limited per ticket per day. Knob lives in reservations_config.
  const limits = (await loadReservationsConfig(admin)).limits;
  const todayStr = new Date().toISOString().slice(0, 10);
  const sameDay = row.reschedules_day === todayStr;
  const usedToday = sameDay && typeof row.reschedules_today === "number"
    ? row.reschedules_today
    : 0;
  if (usedToday >= limits.reschedulesPerTicketPerDay) {
    return json({
      ok: false,
      error:
        `This reservation was already rescheduled ${usedToday} times today — try again tomorrow or cancel it.`,
    }, 429);
  }

  // ── Back to the start of the lifecycle: the place must agree again ────────
  // A CONFIRMED ticket being moved is a MODIFICATION: the place holds a live
  // table, so a1 asks to MOVE it (and modification_of remembers the old slot
  // so a failed re-book still releases the hold — leg 5 via this door).
  // run_id rotation orphans any engine run mid-flight on the old terms.
  Object.assign(patch, {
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
    // The guest named this time. The old window must not survive it.
    ...(patch.reserved_at ? { time_window_minutes: 0 as const } : {}),
    state: "pending",
    consumer_confirmed_at: null,
    confirmed_at: null,
    negotiation_rounds: 0,
    attempts: [],
    // Queued like a new reservation (MESITA-3962): `scheduled` and due now,
    // so the minute cron places the call if the kick below is lost. It used
    // to reset to `idle`, which the cron never wakes: a lost kick left the
    // guest on "Booking" until the table's time had passed.
    attempts_state: "scheduled",
    next_attempt_at: new Date().toISOString(),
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
    ...closeOpenChangePatch(row.change_state, new Date()),
  });

  const write = await writeReservation(admin, { mode: "update", id, patch });
  if (!write.ok) return json({ ok: false, error: write.error }, 500);

  // Ask the place again. The engine acks early and runs the legs in the
  // background, updating this row as it goes.
  const fired = await invokeInternalCaller(
    env,
    "consumer-web-update-reservation",
    "supabase-edgefunc-place-reservation-call",
    { reservation_id: id },
  );

  return json({
    ok: true,
    updated: true,
    reservation_id: id,
    state: "pending",
    reference_code: row.reference_code ?? null,
    reserved_at: (patch.reserved_at as string | undefined) ?? row.reserved_at,
    call_started: fired.ok,
  });
});

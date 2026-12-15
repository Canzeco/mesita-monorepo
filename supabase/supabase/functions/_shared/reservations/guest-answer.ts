// a2's record of the guest's answer and the negotiation loop it drives
// (agent-confirmer-reservation-confirm, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import {
  matchesOffer,
  normalizeAlternatives,
} from "./reservation-alternatives.ts";
import {
  cleanNote,
  esDate,
  fireCancelNotice,
  esTime,
  placeLocalDate,
  staleRunReply,
  ticketByCode,
} from "./agent-tools.ts";
import { type ReservationWriteResult, writeReservation } from "./reservation-doc.ts";
import { type ReservationPatch } from "./reservation-shape.ts";
import {
  offerTakenNoticePatch,
  onTheSpotConfirmPatch,
  placeZoneOf,
  resolveRequestedSlot,
} from "./reservation-confirm.ts";

import {
  RESERVATIONS_OFF_CODE,
  readReservable,
} from "./place-reservable.ts";
import { isBeyondBookingHorizon } from "./reservation-bounds.ts";
import { inNightBan, slotInHours } from "./reservation-hours.ts";
import {
  MAX_NEGOTIATION_ROUNDS,
  negotiationRoundPatch,
} from "./reservation-negotiation.ts";

export type GuestAnswerBody = {
  reference_code?: unknown;
  new_date?: unknown;
  new_time?: unknown;
  note?: unknown;
  run_id?: unknown;
};

/** a2's line when the place's offers were released before the guest's pick landed. */
export const OFFERS_GONE_SAY =
  "Esas opciones ya no están apartadas en el restaurante. Puede pedir una nueva reservación desde la app de Mesita.";

/** a2's line when the time the guest picked has already gone by. */
export const SLOT_PASSED_SAY =
  "Esa hora ya pasó, así que no puedo pedirla. Dígame otra hora que todavía no haya pasado.";

/** a2's line when the offer the guest took falls in the 00:00-06:00 ban. */
export const NIGHT_BAN_SAY =
  "Mesita no reserva entre las 12 de la noche y las 6 de la mañana. Dígame otra hora a partir de las 6 de la mañana.";

/** A guarded write whose guards no longer held (MESITA-5944): with `select`,
 *  writeReservation answers ok:false code PGRST116 rather than a null row. */
export function lostRace(write: ReservationWriteResult): boolean {
  return (!write.ok && write.code === "PGRST116") || (write.ok && !write.row);
}

/** The guest's answer on a2's call: accept, take an offer, or ask for a new slot. */
export async function recordGuestAnswer(
  ctx: { env: EFEnv; admin: SupabaseClient },
  body: GuestAnswerBody,
): Promise<Response> {
  const { env, admin } = ctx;
  const ticket = await ticketByCode(admin, body.reference_code);
  if (!ticket) return json({ ok: false, error: "reservation not found for that reference_code" }, 404);
  // Stale-run guard: a call from an orphaned run writes nothing.
  const stale = staleRunReply(body, ticket);
  if (stale) return stale;

  if (ticket.state === "cancelled") {
    return json({ ok: false, error: "this reservation is cancelled" }, 409);
  }

  const wantsChange = body.new_date !== undefined || body.new_time !== undefined;
  const note = cleanNote(body.note);
  // Dates and times a2 hears and says are the place's (MESITA-3626).
  const zone = await placeZoneOf(admin, ticket.project_id);

  // The guest accepts what the place confirmed: no change asked, or a change
  // that names the time the ticket already has.
  const acceptAsIs = async (): Promise<Response> => {
    // Only a table the place confirmed can be accepted: a pending, declined
    // or released ticket has nothing for the guest to confirm.
    if (ticket.state !== "confirmed") {
      return json({
        ok: false,
        changed: false,
        reference_code: ticket.reference_code,
        error: `this reservation is ${ticket.state}`,
        say:
          "Esa reservación ya se cerró, así que no puedo cambiarla. Puede pedir una nueva desde la app de Mesita.",
      }, 409);
    }
    const patch: ReservationPatch = {
      consumer_confirmed_at: new Date().toISOString(),
    };
    if (note) patch.outcome_note = note;
    // Compare-and-swap on the state and run read above: a ticket that moved
    // meanwhile is not stamped as confirmed.
    const write = await writeReservation(admin, {
      mode: "update",
      id: ticket.id,
      patch,
      match: { state: "confirmed", ...(ticket.run_id ? { run_id: ticket.run_id } : {}) },
      select: "id",
    });
    if (lostRace(write)) {
      return json({
        ok: false,
        changed: false,
        reference_code: ticket.reference_code,
        error: "the reservation changed meanwhile",
        say: "Esa reservación acaba de cambiar; Mesita le avisa por la app cómo quedó.",
      }, 409);
    }
    if (!write.ok) return json({ ok: false, error: write.error }, 500);
    return json({
      ok: true,
      guest_confirmed: true,
      changed: false,
      both_confirmed: true,
      reference_code: ticket.reference_code,
      date_es: esDate(ticket.reserved_at, zone),
      time_es: esTime(ticket.reserved_at, zone),
    });
  };

  // ── No change ───────────────────────────────────────────────────────────────
  if (!wantsChange) return await acceptAsIs();

  // ── Change: alternative picked or a new proposal → new place call ──────────
  // Only a live ticket negotiates: one that ended (an unanswered offer was
  // released, the place declined, nobody answered) is booked again as new.
  if (ticket.state !== "pending" && ticket.state !== "confirmed") {
    return json({
      ok: false,
      changed: false,
      reference_code: ticket.reference_code,
      error: `this reservation is ${ticket.state}`,
      say:
        "Esa reservación ya se cerró, así que no puedo cambiarla. Puede pedir una nueva desde la app de Mesita.",
    }, 409);
  }
  // Partial input defaults from the current reservation (place-local), so
  // "solo cambia la hora" works without the agent re-stating the date.
  const { date, time, next } = resolveRequestedSlot(
    ticket.reserved_at,
    body.new_date,
    body.new_time,
    { trim: false },
    zone,
  );
  if (!next) {
    return json({
      ok: false,
      error: "new_date must be YYYY-MM-DD and new_time HH:mm (place-local)",
    }, 400);
  }
  // An empty or unchanged time is the ticket's own: take the plain accept,
  // never a new round that would re-open a confirmed table (MESITA-6188).
  if (ticket.state === "confirmed" && next.getTime() === new Date(ticket.reserved_at).getTime()) {
    return await acceptAsIs();
  }

  // ── Did the guest just accept one of the place's OWN offers? ─────────────
  // If so the place has already said that slot is free — re-calling it to ask
  // for a slot it volunteered is a question that was answered a minute ago,
  // and calling the guest back afterwards reports news they gave us
  // themselves. a1's counter-offer close asks the place to hold what it
  // offered, so acting on it here is a promise the place already made, not an
  // assumption. The place still hears which time the guest took, and that the
  // others are free, in one notice call (offer_taken, MESITA-5918).
  const offered = normalizeAlternatives(ticket.alternatives);
  if (matchesOffer(offered, date, time, placeLocalDate(ticket.reserved_at, zone))) {
    // An offer whose time has gone by is no longer held.
    if (next.getTime() <= Date.now()) {
      return json({
        ok: false,
        changed: false,
        reference_code: ticket.reference_code,
        error: "that time has already passed",
        say: SLOT_PASSED_SAY,
      }, 409);
    }
    // Nothing is booked 00:00-06:00, even a time the place offered: an offer
    // stored before MESITA-6605 filtered them is refused here.
    if (inNightBan(zone, next)) {
      return json({
        ok: false,
        changed: false,
        reference_code: ticket.reference_code,
        error: "no reservations between 00:00 and 06:00",
        say: NIGHT_BAN_SAY,
      }, 409);
    }
    // a2 is ON the phone with the guest right now — there is nothing left
    // to call them back about.
    const patch: ReservationPatch = {
      ...onTheSpotConfirmPatch({
        next,
        zone,
        notify: "call",
        lastCallState: `guest took the place's own ${date} ${time} offer — confirmed on the spot; a1 tells the place`,
      }),
      // Same write as the confirm: one pick, one notice.
      ...offerTakenNoticePatch(),
    };
    if (note) patch.outcome_note = note;
    // Still pending: the cron may have just released an unanswered offer.
    const confirm = await writeReservation(admin, {
      mode: "update",
      id: ticket.id,
      patch,
      match: { state: "pending" },
      select: "id",
    });
    // A lost compare-and-swap answers PGRST116 (writeReservation with
    // `select`), never a null row: that is the gone line, not a 500.
    if (lostRace(confirm)) {
      return json({
        ok: false,
        changed: false,
        reference_code: ticket.reference_code,
        error: "the place's options are no longer held",
        say: OFFERS_GONE_SAY,
      }, 409);
    }
    if (!confirm.ok) return json({ ok: false, error: confirm.error }, 500);
    await fireCancelNotice(env, "agent-confirmer-reservation-confirm", ticket.id);
    return json({
      ok: true,
      guest_confirmed: true,
      changed: true,
      confirmed_on_the_spot: true,
      both_confirmed: true,
      needs_new_place_call: false,
      reference_code: ticket.reference_code,
      date_es: esDate(next.toISOString(), zone),
      time_es: esTime(next.toISOString(), zone),
      say:
        "Listo, esa opción ya la tenía apartada el restaurante: su mesa queda confirmada. Mesita le avisa al restaurante cuál eligió.",
    });
  }

  // ── A new slot rings the place again: it must still take reservations ────
  // (MESITA-3622) the switch on AND a number to call. Otherwise nothing
  // moves: the reservation stays as it was.
  const reservable = await readReservable(admin, ticket.place_id);
  if (reservable.error) return json({ ok: false, error: reservable.error }, 500);
  if (!reservable.reservable) {
    return json({
      ok: false,
      code: RESERVATIONS_OFF_CODE,
      changed: false,
      reference_code: ticket.reference_code,
      say:
        "Por ahora el restaurante no está recibiendo reservaciones por Mesita, así que no puedo pedirle ese cambio. Su reservación queda como estaba.",
    }, 409);
  }

  // A new slot is judged like the app's reschedule: not in the past, inside
  // the place's hours (never 00:00-06:00), within the booking horizon.
  const slotZone = reservable.zone || zone;
  if (next.getTime() < Date.now()) {
    return json({
      ok: false,
      changed: false,
      reference_code: ticket.reference_code,
      error: "that time has already passed",
      say: SLOT_PASSED_SAY,
    }, 409);
  }
  if (slotInHours(reservable.hours, slotZone, next) === false) {
    return json({
      ok: false,
      changed: false,
      reference_code: ticket.reference_code,
      error: "the place is closed at that time",
      say:
        "El restaurante está cerrado a esa hora. Dígame otra hora dentro de su horario.",
    }, 409);
  }
  if (isBeyondBookingHorizon(next, new Date(), slotZone)) {
    return json({
      ok: false,
      changed: false,
      reference_code: ticket.reference_code,
      error: "that time is more than a month ahead",
      say: "Solo se puede reservar con un mes de anticipación. Dígame una fecha más cercana.",
    }, 409);
  }

  const rounds = ticket.negotiation_rounds ?? 0;
  if (rounds >= MAX_NEGOTIATION_ROUNDS) {
    // Cap reached — note the wish, park in-app, no more calls this ticket.
    await writeReservation(admin, {
      mode: "update",
      id: ticket.id,
      patch: {
        outcome_note:
          `parked after ${rounds} rounds — guest wants ${date} ${time}${note ? ` (${note})` : ""}`
            .slice(0, 300),
      },
    });
    return json({
      ok: true,
      parked: true,
      changed: false,
      reference_code: ticket.reference_code,
      say:
        "Ya hicimos varios intentos con el restaurante; su petición queda anotada y Mesita le confirma por la app.",
    });
  }

  // A new round: fresh place call attempts, the old offers dropped. The
  // booking claim below rotates run_id, so nothing from round 1 lands here.
  // A confirmed table being moved by phone is a MODIFICATION, same as the
  // app's reschedule (MESITA-3962): the old slot rides along.
  const patch = negotiationRoundPatch({
    next,
    roundsDone: rounds,
    movingFrom: ticket.state === "confirmed" ? ticket.reserved_at : null,
  });
  if (note) patch.outcome_note = note;
  // Compare-and-swap on the state read above: an offer the cron released
  // meanwhile must not be revived into a new round.
  const write = await writeReservation(admin, {
    mode: "update",
    id: ticket.id,
    patch,
    match: { state: ticket.state },
    select: "id",
  });
  if (lostRace(write)) {
    return json({
      ok: false,
      changed: false,
      reference_code: ticket.reference_code,
      error: "the reservation changed meanwhile",
      say:
        "Esa reservación acaba de cambiar; Mesita le avisa por la app cómo quedó.",
    }, 409);
  }
  if (!write.ok) return json({ ok: false, error: write.error }, 500);

  // The double call: fire the Booker at the place with the new terms. The
  // engine acks early; its run updates the ticket as it goes.
  const fired = await invokeInternalCaller(
    env,
    "agent-confirmer-reservation-confirm",
    "internal-reservation-call-place",
    { reservation_id: ticket.id },
  );

  return json({
    ok: true,
    guest_confirmed: true,
    changed: true,
    reference_code: ticket.reference_code,
    date_es: esDate(next.toISOString(), zone),
    time_es: esTime(next.toISOString(), zone),
    needs_new_place_call: true,
    place_call_started: fired.ok,
    round: rounds + 1,
  });
}

// Supabase Edge Function — eleven-a2-confirm-reservation (vendor caller)
//
// Caller = eleven-a2: the b2c OUTBOUND Confirmer — the agent leg that calls
// the human guest. Records the guest's answer and DRIVES THE NEGOTIATION LOOP:
//
//   { reference_code, new_date?: "YYYY-MM-DD", new_time?: "HH:mm", note? }
//
// Plain acceptance → consumer_confirmed_at stamps (both-sides-confirmed when the
// place already said yes). A datetime — the guest picking one of the place's
// alternatives OR proposing something entirely new ("mejor mañana a las 9") —
// moves reserved_at, returns the ticket to pending and RE-FIRES the Booker
// (supabase-edgefunc-place-reservation-call) so the place gets the follow-up call:
// consumer ⇒ agent ⇒ business, double calls until both sides match. Partial
// input is fine — a missing date or time defaults from the current reservation.
// Capped at 2 negotiation rounds; past the cap the ticket parks in-app
// (parked: true) instead of dialing again. Each round starts fresh place
// call attempts (MESITA-3630, _shared/reservations/reservation-negotiation.ts).
// Auth: anon bearer + x-agent-secret (see _shared/reservations/agent-tools.ts).
//
// Deploy: supabase functions deploy eleven-a2-confirm-reservation

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { invokeInternalCaller } from "../_shared/core/internal.ts";
import {
  matchesOffer,
  normalizeAlternatives,
} from "../_shared/reservations/reservation-alternatives.ts";
import {
  cleanNote,
  esDate,
  esTime,
  placeLocalDate,
  staleRunReply,
  ticketByCode,
} from "../_shared/reservations/agent-tools.ts";
import { type ReservationPatch, writeReservation } from "../_shared/reservations/reservation-doc.ts";
import {
  onTheSpotConfirmPatch,
  placeZoneOf,
  resolveRequestedSlot,
} from "../_shared/reservations/reservation-confirm.ts";

import {
  RESERVATIONS_OFF_CODE,
  readReservable,
} from "../_shared/reservations/place-reservable.ts";
import {
  MAX_NEGOTIATION_ROUNDS,
  negotiationRoundPatch,
} from "../_shared/reservations/reservation-negotiation.ts";

serveJson("eleven-a2-confirm-reservation", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;

  const body = await readJsonOr<{
    reference_code?: unknown;
    new_date?: unknown;
    new_time?: unknown;
    note?: unknown;
    run_id?: unknown;
  }>(req, {});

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

  // ── No change: the guest accepts what the place confirmed ──────────────────
  if (!wantsChange) {
    const patch: ReservationPatch = {
      consumer_confirmed_at: new Date().toISOString(),
    };
    if (note) patch.outcome_note = note;
    const write = await writeReservation(admin, { mode: "update", id: ticket.id, patch });
    if (!write.ok) return json({ ok: false, error: write.error }, 500);
    return json({
      ok: true,
      guest_confirmed: true,
      changed: false,
      both_confirmed: ticket.state === "confirmed",
      reference_code: ticket.reference_code,
      date_es: esDate(ticket.reserved_at, zone),
      time_es: esTime(ticket.reserved_at, zone),
    });
  }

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

  // ── Did the guest just accept one of the place's OWN offers? ─────────────
  // If so the place has already said that slot is free — re-calling it to ask
  // for a slot it volunteered is a question that was answered a minute ago,
  // and calling the guest back afterwards reports news they gave us
  // themselves. That was 4 calls for one booking; this makes it 2. a1's
  // counter-offer close asks the place to hold what it offered, so acting on
  // it here is a promise the place already made, not an assumption.
  const offered = normalizeAlternatives(ticket.alternatives);
  if (matchesOffer(offered, date, time, placeLocalDate(ticket.reserved_at, zone))) {
    // a2 is ON the phone with the guest right now — there is nothing left
    // to call them back about.
    const patch = onTheSpotConfirmPatch({
      next,
      zone,
      notify: "call",
      lastCallState: `guest took the place's own ${date} ${time} offer — confirmed on the spot`,
    });
    if (note) patch.outcome_note = note;
    // Still pending: the cron may have just released an unanswered offer.
    const confirm = await writeReservation(admin, {
      mode: "update",
      id: ticket.id,
      patch,
      match: { state: "pending" },
      select: "id",
    });
    if (!confirm.ok) return json({ ok: false, error: confirm.error }, 500);
    if (!confirm.row) {
      return json({
        ok: false,
        changed: false,
        reference_code: ticket.reference_code,
        error: "the place's options are no longer held",
        say:
          "Esas opciones ya no están apartadas en el restaurante. Puede pedir una nueva reservación desde la app de Mesita.",
      }, 409);
    }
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
        "Listo, esa opción ya la tenía apartada el restaurante: su mesa queda confirmada. No hace falta otra llamada.",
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
  if (!write.ok) return json({ ok: false, error: write.error }, 500);
  if (!write.row) {
    return json({
      ok: false,
      changed: false,
      reference_code: ticket.reference_code,
      error: "the reservation changed meanwhile",
      say:
        "Esa reservación acaba de cambiar; Mesita le avisa por la app cómo quedó.",
    }, 409);
  }

  // The double call: fire the Booker at the place with the new terms. The
  // engine acks early; its run updates the ticket as it goes.
  const fired = await invokeInternalCaller(
    env,
    "eleven-a2-confirm-reservation",
    "supabase-edgefunc-place-reservation-call",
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
});

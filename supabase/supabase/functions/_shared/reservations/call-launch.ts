// internal-reservation-call-place · the launchers (MESITA-5448).
//
// Everything the engine does after its door and body check: loads the ticket,
// gates the intent, resolves numbers and agents, then one launch<Intent> per
// errand claims the ticket and hands a leg runner (call-legs.ts, call-leg-*.ts) to the background.
// The launchers live in call-launch-intents.ts, the pure gates (offersNotTaken,
// noticeGate, wrongLineStop) in call-launch-gates.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readReservationsConfig } from "./reservations-config.ts";
import { reservationAgentId, resolveElevenLabsKey } from "../integrations/elevenlabs/elevenlabs.ts";
import { normalizeAlternatives } from "./reservation-alternatives.ts";
import { type ReservationLegVars, seatingEs, windowEdges } from "./reservation-legs.ts";
import { readTicket, type FlatGuard, writeReservation } from "./reservation-doc.ts";
import type { ReservationPatch } from "./reservation-shape.ts";
import { rowPlaceId } from "../places/place-id.ts";
import { notifyReservationOutcome } from "./reservation-notification.ts";
import { esDate, esTime } from "./es-speak.ts";
import { PLACE_ZONE_COLUMNS, placeZone } from "../core/local-time.ts";
import { type GuestNameParts, ticketGuestName } from "./reservation-guest-name.ts";
import { endAtDeadEnd } from "./reservation-dead-end.ts";
import { dialNumber, testTarget } from "./place-reservable.ts";
import { loadPlaceNotes, notesForCall } from "../places/place-notes.ts";
import { NOT_BOOKED_STATES } from "./reservation-call-outcome.ts";
import { deferToCallableHour } from "./reservation-callback.ts";
import { readPlaces } from "../places/place-read.ts";
import { type Intent, LAUNCH, type PlaceRow, type TicketRow } from "./call-launch-intents.ts";
import { guestCalls, NO_GUEST_CALLS } from "./guest-calls.ts";
import { cancelNoticeInstead, noticeGate, wrongLineStop } from "./call-launch-gates.ts";

type ConsumerName = GuestNameParts & { phone?: string | null };

/** The engine past its door: reads the ticket, gates the intent, resolves
 *  the numbers, agents and leg vars, then hands one launcher the run. */
export async function launchReservationCall(
  admin: SupabaseClient,
  reservationId: string,
  intent: Intent,
): Promise<Response> {
  const elevenKey = await resolveElevenLabsKey();
  const keyOk = !!elevenKey?.startsWith("sk_");

  // Fetch place separately — reservations.place_id has no
  // PostgREST FK hint to places, so an embed 500s. places.id == projects.id.
  // deno-lint-ignore no-explicit-any
  const { row: r, error: rErr } = await readTicket<TicketRow & { place_id: string | null } & Record<string, any>>(
    admin,
    reservationId,
    "id, consumer_id, reference_code, reserved_at, party_size, notes, state, place_id, is_test, place_phone, consumer_phone, attempts_state, attempts, callback_log, notice_log, reminder_log, call_attempts, callback_attempts, consumer_confirmed_at, consumer_notify, confirm_notify, alternatives, notice_kind, notice_state, notice_attempts, cancelled_by, reminder_state, reminder_attempts, outage_retries, modification_of, reported_verdict, guest_first_name, guest_last_name, time_window_minutes, seating, change_reserved_at, change_party_size, consumer:consumers(full_name, first_name, last_name, phone)",
  );
  if (rErr) return json({ ok: false, error: rErr }, 500);
  if (!r) return json({ ok: false, error: "reservation not found" }, 404);
  const placeId = rowPlaceId(r);
  if (!placeId) return json({ ok: false, error: "reservation has no place" }, 400);
  const guestNotify: "call" | "app" = r.consumer_notify === "app" ? "app" : "call";
  // Per-intent gates — each errand has its own idea of a live ticket.
  if (intent === "book") {
    if (r.state !== "pending") {
      return json({ ok: true, skipped: `reservation is ${r.state}, not pending` });
    }
    if (r.attempts_state === "running") {
      return json({ ok: true, skipped: "intents already running" });
    }
  } else if (intent === "cancel_notice") {
    // A kept-table or pick notice the reaper put back on a ticket cancelled
    // meanwhile becomes the cancel notice, and rings now (MESITA-5927).
    const instead = cancelNoticeInstead(r);
    if (instead) {
      const turned = await writeReservation(admin, {
        mode: "update",
        id: reservationId,
        patch: instead.patch,
        match: instead.match,
        guards: instead.guards,
        select: "id",
      });
      if (!turned.ok && turned.code !== "PGRST116") return json({ ok: false, error: turned.error }, 500);
      // Lost: another engine turned or claimed it, or the notice moved on.
      if (!turned.ok || !turned.row) return json({ ok: true, skipped: "notice changed meanwhile" });
      // The launch below reads what the turn wrote: a fresh ladder, a full
      // outage budget, and a pick's counter_offer verdict (offer_release).
      r.notice_kind = instead.kind;
      r.notice_attempts = 0;
      r.outage_retries = 0;
      if (typeof instead.patch.reported_verdict === "string") r.reported_verdict = instead.patch.reported_verdict;
    }
    // A notice is owed by its columns, not by one state: 'cancelled' is the
    // normal case, and a failed MODIFICATION leaves the ticket unreachable/
    // unresolved while the place still holds the OLD slot. Only the two
    // notices about a live table ring a confirmed one (noticeGate).
    const gate = noticeGate(r.state, r.notice_kind);
    if (!gate.ring) {
      // A notice that is never owed (a live-table notice on a table that left
      // 'confirmed', or no cancellation notice owed at all) is closed, so the
      // minute sweep stops waking it.
      if (gate.moot) {
        await writeReservation(admin, {
          mode: "update",
          id: reservationId,
          patch: { notice_state: "skipped", notice_next_at: null, last_call_state: gate.why },
          // The close is owed to the notice it judged: a notice that moved on
          // meanwhile (a turn to another kind) is not this one's to close.
          match: { state: r.state },
          guards: [{ field: "notice_kind", op: r.notice_kind === null ? "is_null" : "eq", v: r.notice_kind }],
        });
      }
      return json({ ok: true, skipped: gate.why });
    }
  } else if (intent === "reminder") {
    if (r.state !== "confirmed") {
      return json({ ok: true, skipped: `reservation is ${r.state}, not confirmed` });
    }
    if (r.reminder_state !== "scheduled") {
      return json({ ok: true, skipped: "reminder not scheduled" });
    }
  } else {
    // callback_retry: only a still-live verdict warrants re-ringing the guest.
    const confirmationDue = r.state === "confirmed" && !r.consumer_confirmed_at;
    // MESITA-4188: no table, and the guest asked to hear it by phone.
    const notBookedDue = NOT_BOOKED_STATES.includes(r.state) && r.consumer_notify === "call";
    const counterDue = r.state === "pending" &&
      (normalizeAlternatives(r.alternatives).length > 0 || r.reported_verdict === "counter_offer");
    if (!confirmationDue && !counterDue && !notBookedDue) {
      return json({ ok: true, skipped: "callback no longer applicable" });
    }
  }

  // Mesita phones no guest (guest-calls.ts). An errand that would ring one is
  // closed as skipped: the app already told them, and the sweep stops waking it.
  if (!guestCalls.open) {
    const closed: { patch: ReservationPatch; guards: FlatGuard[] } | null = intent === "callback_retry"
      ? { patch: { callback_state: "skipped", callback_next_attempt_at: null }, guards: [{ field: "callback_state", op: "eq", v: "scheduled" }] }
      : intent === "reminder"
      ? { patch: { reminder_state: "skipped", reminder_at: null }, guards: [{ field: "reminder_state", op: "eq", v: "scheduled" }] }
      : intent === "cancel_notice" && r.notice_kind === "guest_cancel"
      ? { patch: { notice_state: "skipped", notice_next_at: null }, guards: [{ field: "notice_state", op: "in", v: ["pending", "scheduled"] }] }
      : null;
    if (closed) {
      const done = await writeReservation(admin, {
        mode: "update",
        id: reservationId,
        patch: { ...closed.patch, last_call_state: NO_GUEST_CALLS },
        guards: closed.guards,
      });
      if (!done.ok && done.code !== "PGRST116") return json({ ok: false, error: done.error }, 500);
      return json({ ok: true, skipped: NO_GUEST_CALLS });
    }
  }

  // A booking with no calling key ends here (MESITA-4144): a 503 would
  // leave the ticket pending until four hours after the table.
  if (!keyOk || !elevenKey) {
    if (intent === "book") {
      await endAtDeadEnd(
        {
          write: async (patch) => {
            const res = await writeReservation(admin, {
              mode: "update",
              id: reservationId,
              patch: patch as ReservationPatch,
              match: { state: "pending" },
              select: "id",
            });
            return res.ok && !!res.row;
          },
          notify: (outcome) =>
            notifyReservationOutcome(admin, {
              consumerId: r.consumer_id,
              reservationId,
              referenceCode: r.reference_code ?? null,
              outcome,
              placeName: null,
              placePhotos: null,
            }),
        },
        "no_key",
        "no ELEVENLABS_KEY",
      );
      return json({ ok: true, ended: "no_key", reservation_id: reservationId });
    }
    return json({ ok: false, error: "ELEVENLABS_KEY not configured" }, 503);
  }

  // A failed read dials nothing: the seeds (test line on, kill switch off)
  // must never stand in for what Admin › Reservations saved. The errand stays
  // as it was and the cron wakes it again (MESITA-6188).
  const cfgRead = await readReservationsConfig(admin);
  if (!cfgRead.ok) {
    console.error(`[reservation-call] reservations config read failed: ${cfgRead.error}`);
    return json({ ok: false, error: "reservations config unreadable" }, 503);
  }
  const cfg = cfgRead.config;
  const { data: agentsRow, error: agentsErr } = await admin
    .from("app_config")
    .select("agents_config")
    .eq("id", 1)
    .maybeSingle();
  if (agentsErr) {
    console.error(`[reservation-call] agents config read failed: ${agentsErr.message}`);
    return json({ ok: false, error: "agents config unreadable" }, 503);
  }
  const settings = agentsRow as { agents_config?: unknown } | null;

  if (intent === "reminder" && !cfg.reminder.enabled) {
    return json({ ok: true, skipped: "reminder knob off" });
  }

  const { data: placeRow, error: placeErr } = await readPlaces(admin, `name, photos, phone, reservation_target, hours, ${PLACE_ZONE_COLUMNS}`, { raw: true })
    .eq("id", placeId)
    .maybeSingle();
  // A failed read is not "this place has no number": write nothing, so the
  // cron wakes the errand again (MESITA-6188).
  if (placeErr) {
    console.error(`[reservation-call] place read failed: ${placeErr.message}`);
    return json({ ok: false, error: "place read failed" }, 500);
  }
  const place = (placeRow ?? null) as PlaceRow | null;

  // ── Kill switch: no outbound reservation call of ANY kind while on ────────
  // Park (not drop) so flipping the switch off resumes everything via the
  // cron within a minute of each parked clock coming due.
  if (cfg.limits.killSwitch) {
    const inHalfHour = new Date(Date.now() + 30 * 60_000).toISOString();
    const parkPatch: ReservationPatch = intent === "book"
      ? { attempts_state: "scheduled", next_attempt_at: inHalfHour }
      : intent === "callback_retry"
      ? { callback_state: "scheduled", callback_next_attempt_at: inHalfHour }
      : intent === "reminder"
      // A parked reminder still keeps the guest's quiet hours (MESITA-6188).
      ? { reminder_state: "scheduled", reminder_at: deferToCallableHour(new Date(inHalfHour), placeZone(place)).at.toISOString() }
      : { notice_state: "scheduled", notice_next_at: inHalfHour };
    // Only a leg still WAITING is parked: a finished or in-flight one would
    // be brought back to life by the write (MESITA-6188).
    const waiting: FlatGuard[] = intent === "book"
      ? [{ field: "state", op: "eq", v: "pending" }, { field: "attempts_state", op: "in", v: ["idle", "scheduled"] }]
      : intent === "callback_retry"
      ? [{ field: "callback_state", op: "eq", v: "scheduled" }]
      : intent === "reminder"
      ? [{ field: "reminder_state", op: "eq", v: "scheduled" }]
      : [{ field: "notice_state", op: "in", v: ["pending", "scheduled"] }];
    const parked = await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: { ...parkPatch, last_call_state: "kill switch on — all calls held" },
      guards: waiting,
    });
    if (!parked.ok && parked.code !== "PGRST116") {
      console.error(`[reservation-call] kill-switch park failed: ${parked.error}`);
    }
    return json({ ok: true, skipped: "kill switch on — parked 30 min" });
  }

  // Fleet routing: calls to the place ride a1, calls to the guest a2 — ids
  // written by sync-reservationist mode "fleet"; the fallback is a1's id.
  const fleet = ((settings?.agents_config as Record<string, unknown> | null)?.agents ?? null) as
    | Record<string, { id?: string } | undefined>
    | null;
  const bookerAgentId = fleet?.a1?.id?.trim() || reservationAgentId();
  const confirmerAgentId = fleet?.a2?.id?.trim() || reservationAgentId();

  const consumer = (r.consumer ?? null) as ConsumerName | null;
  const consumerNumber = (r.consumer_phone ?? consumer?.phone ?? "").trim();

  // ── Resolve the business number (MESITA-3622): the ticket's own → the test
  // target while testCall is on → the Reservations phone → Google's.
  // Reservations are received by phone; the place's channel pick decides
  // nothing. The test target is the test line, or (MESITA-4149) the phone of
  // the guest who made this reservation, who then plays the restaurant; a
  // guest with no phone rings the test line instead (testTarget, MESITA-7176).
  const test = testTarget(cfg.testCall, consumerNumber);
  const { number: businessNumber, via } = dialNumber({
    ticketPhone: r.place_phone,
    // A number pinned during a test dial is not the place's number (MESITA-4146).
    usePinned: cfg.testCall.enabled,
    testNumber: test.number,
    testVia: test.via,
    place,
  });
  const dialsPlace = intent === "book" ||
    (intent === "cancel_notice" && r.notice_kind !== "guest_cancel" && r.notice_kind !== null);
  if (!businessNumber && dialsPlace) {
    // Only a place-dialing errand dies on a missing place number — and a
    // cancel notice must never corrupt attempts_state (it's 'cancelled').
    if (intent === "book") {
      // A dead end: end the ticket and tell the guest (MESITA-3619). Only a
      // ticket still pending and unclaimed ends here.
      await endAtDeadEnd(
        {
          write: async (patch) => {
            const res = await writeReservation(admin, {
              mode: "update",
              id: reservationId,
              patch: patch as ReservationPatch,
              match: { state: "pending" },
              select: "id",
            });
            return res.ok && !!res.row;
          },
          notify: (outcome) =>
            notifyReservationOutcome(admin, {
              consumerId: r.consumer_id,
              reservationId,
              referenceCode: r.reference_code ?? null,
              outcome,
              placeName: place?.name ?? null,
              placePhotos: place?.photos ?? null,
            }),
        },
        cfg.testCall.enabled ? "test_no_phone" : "no_number",
        `no number to dial (${via})`,
        {},
        // An App + call guest hears it from a2 (MESITA-5920).
        { consumerNotify: r.consumer_notify, zone: placeZone(place), reservedAt: r.reserved_at },
      );
    } else {
      await writeReservation(admin, {
        mode: "update",
        id: reservationId,
        patch: {
          notice_state: "failed",
          last_call_state: `cancel notice — no place number (${via})`,
        },
      });
    }
    return json({ ok: false, error: `no number to dial (${via})` }, 422);
  }
  if (intent === "cancel_notice") {
    const stop = wrongLineStop(r, businessNumber);
    if (stop) {
      const flagged = await writeReservation(admin, {
        mode: "update",
        id: reservationId,
        patch: stop.patch,
        match: stop.match,
        guards: stop.guards,
        select: "id",
      });
      if (!flagged.ok && flagged.code !== "PGRST116") return json({ ok: false, error: flagged.error }, 500);
      // Lost: another engine claimed the notice, or it moved on.
      if (!flagged.ok || !flagged.row) return json({ ok: true, skipped: "notice changed meanwhile" });
      return json({ ok: true, skipped: stop.why });
    }
  }

  const runId = crypto.randomUUID();
  // Every time this run speaks or schedules is the place's (MESITA-3626).
  const placeTz = placeZone(place);
  const modificationOfIso = typeof r.modification_of === "string" ? r.modification_of : null;
  const legVars: ReservationLegVars = {
    placeName: place?.name?.trim() || "el lugar",
    guestName: ticketGuestName({ guest_first_name: r.guest_first_name, guest_last_name: r.guest_last_name, consumer }, "el cliente"),
    referenceCode: (r.reference_code ?? "").trim(),
    zone: placeTz,
    maxCallMinutes: cfg.retry.maxCallMinutes,
    partySize: r.party_size,
    dateEs: esDate(r.reserved_at, placeTz),
    timeEs: esTime(r.reserved_at, placeTz),
    specialRequests: (r.notes ?? "").trim(),
    placeNotes: placeId ? notesForCall(await loadPlaceNotes(admin, placeId)) : "",
    runId,
    modificationOf: modificationOfIso
      ? { dateEs: esDate(modificationOfIso, placeTz), timeEs: esTime(modificationOfIso, placeTz) }
      : null,
    // MESITA-3957: what a1 may take alone. A move or a guest's own pick asks
    // the exact time (the guest already chose it).
    ...(() => {
      const edges = modificationOfIso ? null : windowEdges(r.reserved_at, r.time_window_minutes);
      return edges ? { windowFromEs: esTime(edges.from, placeTz), windowToEs: esTime(edges.to, placeTz) } : {};
    })(),
    seatingEs: seatingEs(r.seating),
  };

  return LAUNCH[intent]({
    admin,
    reservationId,
    r,
    intent,
    elevenKey,
    cfg,
    place,
    placeId,
    placeTz,
    businessNumber,
    via,
    consumerNumber,
    bookerAgentId,
    confirmerAgentId,
    guestNotify,
    runId,
    modificationOfIso,
    legVars,
  });
}

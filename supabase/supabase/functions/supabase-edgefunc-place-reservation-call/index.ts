// Supabase Edge Function — supabase-edgefunc-place-reservation-call (internal)
//
// THE Reservationist call engine — the sandbox AND the admin Playground are
// retired (2026-07-27): every ticket is a real public.reservation_tickets row and
// testing happens through the consumer app with config testCall mode ON (the
// place leg dials the test line instead of a real place). Invoked with
// { reservation_id } by:
//   · consumer-web-create-reservation  (guest tapped Reserve)
//   · eleven-a2-confirm-reservation    (negotiation re-fire: the guest picked
//     an alternative or proposed a new datetime → fresh Booker call)
//
// ACK-EARLY: validates + marks attempts_state='running', then the leg runs in
// an EdgeRuntime background task and the response returns immediately — the
// creator EFs never block on a phone call.
//
// CALLS END BY MESSAGE (MESITA-3618): a run PLACES one call, saves its
// conversation_id on the ticket and returns. It never watches the call. How
// the call ended arrives from eleven-webhook-post-call (or the retry cron's
// one read of a call still owed after 10 min) and
// _shared/reservations/reservation-call-outcome.ts applies it — so a crash mid-call can
// neither lose a yes nor redial the place.
//
//   Leg 1 · consumer → business  up to ATTEMPTS (fixed 2) call intents — the
//     agent calls the place ON BEHALF OF the guest; no answer → next intent.
//     Once answered, the verdict: what a1 RECORDED via a1_report_outcome
//     (confirmed / counter_offer + alternatives / declined) outranks the
//     post-call analysis heuristic (call_successful=success → CONFIRMED).
//   Leg 2 · business → consumer  after a confirmation (call_context
//     "confirmation") OR a counter-offer (call_context "counter_offer", the
//     alternatives ride venue_alternatives) the outcome door parks the guest
//     call due now and kicks this engine with intent callback_retry (leg 3's
//     launcher). Skipped when the ticket has no guest number. On a
//     counter-offer the ticket STAYS pending — the guest's pick lands through
//     eleven-a2-confirm-reservation, which re-fires this engine (≤2 rounds).
//
// RETRIES ARE OPEN-HOURS AWARE (no longer seconds apart): a no-answer parks
// the ticket with attempts_state='scheduled' + next_attempt_at — +5 min if the
// place is open right now, else ~30 min after it next opens — and
// supabase-cron-retry-reservations wakes it. A run therefore places ONE call
// and returns; the run that resumes reads call_attempts and continues the
// sequence. See _shared/reservation-retry.ts.
//
// Number resolution, per side:
//   business — reservations.place_phone when pre-resolved (test tickets),
//     else config testCall (test mode defaults ON → never rings a real place
//     by accident), else the Reservations phone (place_profiles.reservation_target),
//     else Google's place_profiles.phone (MESITA-3622, _shared/reservations/place-reservable.ts).
//   consumer — reservations.consumer_phone when pre-resolved, else the
//     consumer's own phone; empty → leg 2 is skipped.
//
// And per LINE: leg 1 dials FROM the place-facing line, leg 2 FROM the
// guest-facing one, so each side saves a different caller ID and a callback
// reaches the right inbound agent (a4 for places, a3 for guests) without a
// caller-ID lookup. An unresolvable consumer line degrades to the business
// line rather than dropping a reservation that may already be confirmed.
//
// State transitions (reservation_state enum): pending → confirmed |
// declined | unreachable | unresolved. Every booking dead end — no number,
// outage clock spent, missing key, crash — ENDS the ticket (unresolved) and
// tells the guest (_shared/reservations/reservation-dead-end.ts, MESITA-3619). Every
// verdict the guest must hear about — those four, plus a counter-offer —
// also writes a Me › Notifications row (_shared/reservations/reservation-notification.ts).
//
// Auth: verify_jwt = true + requireInternalRequest — internal callers only.
//
// Layout: this file validates, gates, resolves numbers and claims the ticket
// (one launch<Intent> per errand); legs.ts holds the background leg runners.
//
// Deploy: supabase functions deploy supabase-edgefunc-place-reservation-call

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { runInBackground } from "../_shared/core/background.ts";
import {
  ATTEMPTS,
  coerceReservationsCallConfig,
  type ReservationsCallConfig,
} from "../_shared/reservations/reservations-config.ts";
import { reservationAgentId, resolveElevenLabsKey } from "../_shared/integrations/elevenlabs/elevenlabs.ts";
import { alternativesToSpeech, normalizeAlternatives } from "../_shared/reservations/reservation-alternatives.ts";
import { type ReservationLegVars, seatingEs, windowEdges } from "../_shared/reservations/reservation-legs.ts";
import {
  type ReservationAttempt,
  type ReservationPatch,
  validateReservationPatch,
  writeReservation,
} from "../_shared/reservations/reservation-doc.ts";
import { rowPlaceId } from "../_shared/places/place-id.ts";
import { notifyReservationOutcome } from "../_shared/reservations/reservation-notification.ts";
import { esDate, esTime } from "../_shared/reservations/es-speak.ts";
import { PLACE_ZONE_COLUMNS, placeZone } from "../_shared/core/local-time.ts";
import { type GuestNameParts, ticketGuestName } from "../_shared/reservations/reservation-guest-name.ts";
import { endAtDeadEnd } from "../_shared/reservations/reservation-dead-end.ts";
import { changeToSpeech } from "../_shared/reservations/reservation-change.ts";
import { dialNumber } from "../_shared/reservations/place-reservable.ts";
import { loadPlaceNotes, notesForCall } from "../_shared/places/place-notes.ts";
import { type GuestCallContext, runCallbackRetry, runCancelNotice, runIntents, runReminder } from "./legs.ts";
import { NOT_BOOKED_STATES } from "../_shared/reservations/reservation-call-outcome.ts";

// intent: "book" (default) = the two-leg booking run · "callback_retry" =
// re-ring the guest on a still-live verdict (leg 3) · "cancel_notice" = tell
// the side that DIDN'T cancel (legs 5/6, notice_kind picks a1-place/a2-guest).
type Body = { reservation_id?: string; intent?: string };
type Intent = "book" | "callback_retry" | "cancel_notice" | "reminder";

type ConsumerName = GuestNameParts & { phone?: string | null };

type PlaceRow = {
  name?: string | null;
  photos?: unknown;
  phone?: string | null;
  reservation_target?: string | null;
  hours?: unknown;
  lng?: number | null;
  timezone?: string | null;
};

/** The ticket columns the launchers read (the handler's select). */
type TicketRow = {
  consumer_id: string;
  reference_code: string | null;
  reserved_at: string;
  state: string;
  notice_kind: string | null;
  notice_attempts: unknown;
  callback_attempts: unknown;
  call_attempts: unknown;
  outage_retries: unknown;
  attempts: unknown;
  alternatives: unknown;
  reported_verdict: string | null;
  /** "When you're booked: App + call me" (MESITA-4187). */
  confirm_notify?: string | null;
  /** A change the place asked for and the guest did not take (MESITA-4073). */
  change_reserved_at: string | null;
  change_party_size: number | null;
};

/** Everything the handler resolved before an intent claims its ticket. */
type LaunchCtx = {
  admin: SupabaseClient;
  reservationId: string;
  r: TicketRow;
  intent: Intent;
  elevenKey: string;
  cfg: ReservationsCallConfig;
  place: PlaceRow | null;
  placeId: string;
  /** The place's IANA zone (MESITA-3626, _shared/core/local-time.ts placeZone). */
  placeTz: string;
  businessNumber: string;
  via: string;
  consumerNumber: string;
  bookerAgentId: string;
  confirmerAgentId: string;
  guestNotify: "call" | "app";
  runId: string;
  modificationOfIso: string | null;
  legVars: ReservationLegVars;
};

// Legs 5/6 · claim the owed cancellation notice, then ring the side that
// didn't cancel in the background.
async function launchCancelNotice(ctx: LaunchCtx): Promise<Response> {
  const {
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
    consumerNumber,
    bookerAgentId,
    confirmerAgentId,
    guestNotify,
    runId,
    modificationOfIso,
    legVars,
  } = ctx;
  const kind = r.notice_kind as "place_cancel" | "guest_cancel" | "change_declined";
  // change_declined tells the PLACE the guest kept the original table
  // (MESITA-4073); only guest_cancel rings the guest.
  const placeSide = kind !== "guest_cancel";
  const toNumber = placeSide ? businessNumber : consumerNumber;
  if (!toNumber) {
    await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: {
        notice_state: "failed",
        last_call_state: `cancel notice (${kind}) — no number to dial`,
      },
    });
    return json({ ok: false, error: "no number to dial for the notice" }, 422);
  }
  // Claim it compare-and-swap style: the cancel EF and the cron may both
  // fire — whoever flips pending/scheduled → running places the call. The
  // claim rotates run_id so a stale runner can never write over this one.
  // Routed through validateReservationPatch directly (not the writeReservation
  // door — this update's `.in("notice_state", …)` filter is a shape the door
  // doesn't model; see reservation-doc.ts's header and the same idiom in
  // supabase-cron-retry-reservations).
  const noticeClaimValidated = validateReservationPatch({
    notice_state: "running",
    notice_next_at: null,
    // 'running' spans dialing AND the placed call: a stale id from the last
    // rung must never match a late webhook (reservation-call-outcome.ts).
    notice_conversation_id: null,
    run_id: runId,
    claimed_at: new Date().toISOString(),
  });
  if (!noticeClaimValidated.ok) {
    return json({ ok: false, error: noticeClaimValidated.error }, 500);
  }
  const { data: claimed } = await admin
    .from("reservation_tickets")
    .update(noticeClaimValidated.patch)
    .eq("id", reservationId)
    .in("notice_state", ["pending", "scheduled"])
    .select("id");
  if (!claimed?.length) return json({ ok: true, skipped: "notice already claimed" });
  // A place RELEASE speaks about the OLD slot — the one the place is still
  // holding — not the ticket's new ask. That includes a guest who cancelled
  // a pending move: the new time was never confirmed, so modification_of is
  // still the hold (MESITA-4146). A confirmed move clears modification_of.
  const noticeLegVars: ReservationLegVars =
    kind === "place_cancel" && modificationOfIso
      ? { ...legVars, dateEs: esDate(modificationOfIso, placeTz), timeEs: esTime(modificationOfIso, placeTz) }
      : legVars;
  // An offer nobody took (released by the cron, or cancelled by the guest
  // while it was open): the place never booked the asked slot — it held its
  // own options, so a1 asks it to free THOSE (MESITA-3630). A modification
  // still releases the old booking above, which is what the place holds.
  const offerRelease = kind === "place_cancel" && !modificationOfIso &&
    r.reported_verdict === "counter_offer";
  runInBackground(
    runCancelNotice({
      admin,
      reservationId,
      runId,
      key: elevenKey,
      kind,
      attemptsDone: typeof r.notice_attempts === "number" ? r.notice_attempts : 0,
      outageRetries: typeof r.outage_retries === "number" ? r.outage_retries : 0,
      toNumber,
      agentId: placeSide ? bookerAgentId : confirmerAgentId,
      legVars: noticeLegVars,
      placeHours: place?.hours ?? null,
      placeTz,
      reservedAtIso: r.reserved_at,
      projectId: placeId,
      placeCallCap: cfg.limits.placeCallsPerPlacePerDay,
      guestNotify,
      placeContext: kind === "change_declined" ? "change_declined" : offerRelease ? "offer_release" : "cancellation",
      // The change the guest did not take rides venue_alternatives, spoken.
      alternativesText: kind === "change_declined"
        ? changeToSpeech(r, placeTz)
        : offerRelease
        ? alternativesToSpeech(normalizeAlternatives(r.alternatives))
        : "",
    }),
  );
  return json({ ok: true, started: true, intent, reservation_id: reservationId });
}

// Leg 3 · claim a parked guest callback, then re-ring the guest in the
// background.
async function launchCallbackRetry(ctx: LaunchCtx): Promise<Response> {
  const {
    admin,
    reservationId,
    r,
    intent,
    elevenKey,
    placeTz,
    consumerNumber,
    confirmerAgentId,
    guestNotify,
    runId,
    legVars,
  } = ctx;
  // Why a2 rings (MESITA-4188): a confirmed table, a place's other times, or
  // no table at all. Each reads the guest's own choice: "When you're booked"
  // is confirm_notify (MESITA-4187); "If we can't book you" is consumer_notify.
  const context: GuestCallContext = r.state === "confirmed"
    ? "confirmation"
    : NOT_BOOKED_STATES.includes(r.state)
    ? "not_booked"
    : "counter_offer";
  const callNotify: "call" | "app" = context === "confirmation"
    ? (r.confirm_notify === "call" ? "call" : "app")
    : guestNotify;
  if (callNotify === "app") {
    await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: {
        callback_state: "skipped",
        callback_next_attempt_at: null,
        last_call_state: "callback retry — guest prefers app-only; no call",
      },
    });
    return json({ ok: true, skipped: "guest prefers app-only" });
  }
  if (!consumerNumber) {
    await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: {
        callback_state: "skipped",
        callback_next_attempt_at: null,
        last_call_state: "callback retry — no guest number",
      },
    });
    return json({ ok: true, skipped: "no guest number" });
  }
  // Claim it CAS-style — a single `.eq()` match beyond id, so this is the
  // writeReservation door itself, not a hand-built query.
  const callbackClaim = await writeReservation(admin, {
    mode: "update",
    id: reservationId,
    patch: {
      callback_state: "calling",
      callback_next_attempt_at: null,
      callback_conversation_id: null,
      run_id: runId,
      claimed_at: new Date().toISOString(),
    },
    match: { callback_state: "scheduled" },
    select: "id",
  });
  if (!callbackClaim.ok || !callbackClaim.row) {
    return json({ ok: true, skipped: "callback already claimed" });
  }
  runInBackground(
    runCallbackRetry({
      admin,
      reservationId,
      runId,
      key: elevenKey,
      context,
      alternativesText: context === "counter_offer"
        ? alternativesToSpeech(normalizeAlternatives(r.alternatives))
        : "",
      consumerNumber,
      confirmerAgentId,
      legVars,
      attemptsDone: typeof r.callback_attempts === "number" ? r.callback_attempts : 0,
      outageRetries: typeof r.outage_retries === "number" ? r.outage_retries : 0,
      placeTz,
      reservedAtIso: r.reserved_at,
      guestNotify: callNotify,
    }),
  );
  return json({ ok: true, started: true, intent, reservation_id: reservationId });
}

// Leg 7 · claim the scheduled reminder, then ring the guest in the background.
async function launchReminder(ctx: LaunchCtx): Promise<Response> {
  const {
    admin,
    reservationId,
    r,
    intent,
    elevenKey,
    cfg,
    placeTz,
    consumerNumber,
    confirmerAgentId,
    guestNotify,
    runId,
    legVars,
  } = ctx;
  if (guestNotify === "app") {
    await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: {
        reminder_state: "skipped",
        reminder_at: null,
        last_call_state: "reminder — guest prefers app-only; no call",
      },
    });
    return json({ ok: true, skipped: "guest prefers app-only" });
  }
  const reminderClaim = await writeReservation(admin, {
    mode: "update",
    id: reservationId,
    patch: {
      reminder_state: "calling",
      reminder_at: null,
      reminder_conversation_id: null,
      run_id: runId,
      claimed_at: new Date().toISOString(),
    },
    match: { reminder_state: "scheduled" },
    select: "id",
  });
  if (!reminderClaim.ok || !reminderClaim.row) {
    return json({ ok: true, skipped: "reminder already claimed" });
  }
  runInBackground(
    runReminder({
      admin,
      reservationId,
      runId,
      key: elevenKey,
      consumerNumber,
      confirmerAgentId,
      legVars,
      outageRetries: typeof r.outage_retries === "number" ? r.outage_retries : 0,
      reservedAtIso: r.reserved_at,
      placeTz,
      guestNotify,
      reminderEnabled: cfg.reminder.enabled,
    }),
  );
  return json({ ok: true, started: true, intent, reservation_id: reservationId });
}

// Legs 1→2 · claim the booking run, then ring the place in the background.
async function launchBook(ctx: LaunchCtx): Promise<Response> {
  const {
    admin,
    reservationId,
    r,
    cfg,
    place,
    placeId,
    placeTz,
    businessNumber,
    via,
    consumerNumber,
    bookerAgentId,
    runId,
    modificationOfIso,
    legVars,
  } = ctx;
  // Claim the booking run compare-and-swap style: only ONE engine may flip a
  // non-running pending ticket to running (the old read-then-write let two
  // concurrent invokes both pass the gate and double-dial the place). The
  // claim rotates run_id — every background write is guarded by it.
  // Routed through validateReservationPatch directly (not the writeReservation
  // door — this update's `.or(...)` filter is a shape the door doesn't model;
  // see reservation-doc.ts's header and the same idiom in
  // supabase-cron-retry-reservations).
  const bookClaimValidated = validateReservationPatch({
    attempts_state: "running",
    run_id: runId,
    claimed_at: new Date().toISOString(),
    next_attempt_at: null,
    attempts_planned: ATTEMPTS,
    place_phone: businessNumber,
    consumer_phone: consumerNumber || null,
    // A stale verdict from a previous negotiation round must never be read
    // as this run's outcome — and a new errand starts a fresh guest ladder.
    reported_verdict: null,
    reported_time: null,
    confirmed_terms: null,
    // 'running' spans dialing AND the placed call; the id is set only once
    // this run's call is placed (reservation-call-outcome.ts joins on it).
    last_conversation_id: null,
    callback_attempts: 0,
    callback_next_attempt_at: null,
    // A guest call still ringing from the last round (a2 re-fired this
    // engine mid-call) owes this round nothing: its late outcome must not
    // land here, and the reaper must not re-ring it.
    callback_state: "none",
    callback_conversation_id: null,
  });
  if (!bookClaimValidated.ok) {
    return json({ ok: false, error: bookClaimValidated.error }, 500);
  }
  const { data: bookClaim } = await admin
    .from("reservation_tickets")
    .update(bookClaimValidated.patch)
    .eq("id", reservationId)
    .eq("state", "pending")
    .or("attempts_state.is.null,attempts_state.neq.running")
    .select("id");
  if (!bookClaim?.length) {
    return json({ ok: true, skipped: "booking already claimed" });
  }

  runInBackground(
    runIntents({
      admin,
      reservationId,
      attemptsPlanned: ATTEMPTS,
      attemptsDone: typeof r.call_attempts === "number" ? r.call_attempts : 0,
      priorAttempts: Array.isArray(r.attempts) ? (r.attempts as ReservationAttempt[]) : [],
      placeHours: place?.hours ?? null,
      placeTz,
      reservedAtIso: r.reserved_at,
      businessNumber,
      bookerAgentId,
      legVars,
      runId,
      projectId: placeId,
      outageRetries: typeof r.outage_retries === "number" ? r.outage_retries : 0,
      placeCallCap: cfg.limits.placeCallsPerPlacePerDay,
      modificationOfIso,
      notify: (outcome) =>
        notifyReservationOutcome(admin, {
          consumerId: r.consumer_id,
          reservationId,
          referenceCode: r.reference_code ?? null,
          outcome,
          placeName: place?.name ?? null,
          placePhotos: place?.photos ?? null,
        }),
    }),
  );

  return json({
    ok: true,
    started: true,
    reservation_id: reservationId,
    dialed: businessNumber,
    via,
  });
}

// One launcher per intent; each claims its ticket compare-and-swap style and
// hands the leg runner (legs.ts) to the background task.
const LAUNCH: Record<Intent, (ctx: LaunchCtx) => Promise<Response>> = {
  cancel_notice: launchCancelNotice,
  callback_retry: launchCallbackRetry,
  reminder: launchReminder,
  book: launchBook,
};

serveJson("supabase-edgefunc-place-reservation-call", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const reservationId = bodyRes.body.reservation_id;
  if (!reservationId || typeof reservationId !== "string") {
    return json({ ok: false, error: "reservation_id required" }, 400);
  }
  const intent: Intent = bodyRes.body.intent === "callback_retry" ||
      bodyRes.body.intent === "cancel_notice" ||
      bodyRes.body.intent === "reminder"
    ? bodyRes.body.intent
    : "book";

  const elevenKey = await resolveElevenLabsKey();
  const keyOk = !!elevenKey?.startsWith("sk_");

  // Fetch place separately — reservation_tickets.place_id has no
  // PostgREST FK hint to places, so an embed 500s. places.id == projects.id.
  const { data: r, error: rErr } = await admin
    .from("reservation_tickets")
    .select(
      "id, consumer_id, reference_code, reserved_at, party_size, notes, state, place_id, is_test, place_phone, consumer_phone, attempts_state, attempts, call_attempts, callback_attempts, consumer_confirmed_at, consumer_notify, confirm_notify, alternatives, notice_kind, notice_state, notice_attempts, reminder_state, reminder_attempts, outage_retries, modification_of, reported_verdict, guest_first_name, guest_last_name, time_window_minutes, seating, change_reserved_at, change_party_size, consumer:consumers(full_name, first_name, last_name, phone)",
    )
    .eq("id", reservationId)
    .maybeSingle();
  if (rErr) return json({ ok: false, error: rErr.message }, 500);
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
    // A notice is owed by its columns, not by one state: 'cancelled' is the
    // normal case, and a failed MODIFICATION leaves the ticket unreachable/
    // unresolved while the place still holds the OLD slot. A live ticket
    // never owes one.
    if (r.notice_kind === "change_declined") {
      // The one notice about a LIVE table: the guest kept the original
      // (MESITA-4073). Gone if the table is no longer confirmed.
      if (r.state !== "confirmed") {
        return json({ ok: true, skipped: `reservation is ${r.state} — the kept-table notice is moot` });
      }
    } else {
      if (r.state === "pending" || r.state === "confirmed") {
        return json({ ok: true, skipped: `reservation is ${r.state} — no notice while live` });
      }
      if (r.notice_kind !== "place_cancel" && r.notice_kind !== "guest_cancel") {
        return json({ ok: true, skipped: "no cancellation notice owed" });
      }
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

  // A booking with no calling key ends here (MESITA-4144). Returning 503
  // used to leave the ticket pending until four hours after the table.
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

  const { data: settings } = await admin
    .from("app_config")
    .select("reservations_config, agents_config")
    .eq("id", 1)
    .maybeSingle();
  const cfg = coerceReservationsCallConfig(settings?.reservations_config);

  if (intent === "reminder" && !cfg.reminder.enabled) {
    return json({ ok: true, skipped: "reminder knob off" });
  }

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
      ? { reminder_state: "scheduled", reminder_at: inHalfHour }
      : { notice_state: "scheduled", notice_next_at: inHalfHour };
    await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: { ...parkPatch, last_call_state: "kill switch on — all calls held" },
    });
    return json({ ok: true, skipped: "kill switch on — parked 30 min" });
  }

  // Fleet routing: calls to the place ride a1, calls to the guest a2 — ids
  // written by sync-reservationist mode "fleet"; the fallback is a1's id.
  const fleet = ((settings?.agents_config as Record<string, unknown> | null)?.agents ?? null) as
    | Record<string, { id?: string } | undefined>
    | null;
  const bookerAgentId = fleet?.a1?.id?.trim() || reservationAgentId();
  const confirmerAgentId = fleet?.a2?.id?.trim() || reservationAgentId();

  const { data: placeRow } = await admin
    .from("place_profiles")
    .select(`name, photos, phone, reservation_target, hours, ${PLACE_ZONE_COLUMNS}`)
    .eq("id", placeId)
    .maybeSingle();
  const place = (placeRow ?? null) as PlaceRow | null;

  const consumer = (r.consumer ?? null) as ConsumerName | null;
  const consumerNumber = (r.consumer_phone ?? consumer?.phone ?? "").trim();

  // ── Resolve the business number (MESITA-3622): the ticket's own → the test
  // target while testCall is on → the Reservations phone → Google's.
  // Reservations are received by phone; the place's channel pick decides
  // nothing. The test target is the test line, or (MESITA-4149) the phone of
  // the guest who made this reservation, who then plays the restaurant; a
  // guest with no phone dead-ends like a place with no number.
  const guestPlaysPlace = cfg.testCall.enabled && cfg.testCall.target === "guest";
  const { number: businessNumber, via } = dialNumber({
    ticketPhone: r.place_phone,
    // A number pinned during a test dial is not the place's number (MESITA-4146).
    usePinned: cfg.testCall.enabled,
    testNumber: cfg.testCall.enabled ? (guestPlaysPlace ? consumerNumber : cfg.testCall.number) : null,
    testVia: guestPlaysPlace ? "test mode: the guest's phone" : "test-mode number",
    place,
  });
  const dialsPlace = intent === "book" ||
    (intent === "cancel_notice" && (r.notice_kind === "place_cancel" || r.notice_kind === "change_declined"));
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
        "no_number",
        `no number to dial (${via})`,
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

  const runId = crypto.randomUUID();
  // Every time this run speaks or schedules is the place's (MESITA-3626).
  const placeTz = placeZone(place);
  const modificationOfIso = typeof r.modification_of === "string" ? r.modification_of : null;
  const legVars: ReservationLegVars = {
    placeName: place?.name?.trim() || "el lugar",
    guestName: ticketGuestName({ guest_first_name: r.guest_first_name, guest_last_name: r.guest_last_name, consumer }, "el cliente"),
    referenceCode: (r.reference_code ?? "").trim(),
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
});

// internal-reservation-call-place · the launchers (MESITA-5448).
//
// One launch<Intent> per errand: each claims its ticket compare-and-swap
// style and hands a leg runner (call-legs.ts, call-leg-*.ts) to the
// background. call-launch.ts gates the intent and resolves the LaunchCtx.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { runInBackground } from "../core/background.ts";
import type { ReservationsCallConfig } from "./reservations-config.ts";
import { alternativesToSpeech, normalizeAlternatives } from "./reservation-alternatives.ts";
import type { ReservationLegVars } from "./reservation-legs.ts";
import { claimBookingLeg, claimNoticeLeg, type FlatGuard, writeReservation } from "./reservation-doc.ts";
import type { NoticeKind, ReservationAttempt } from "./reservation-shape.ts";
import { validateReservationPatch } from "./reservation-validate.ts";
import { notifyReservationOutcome } from "./reservation-notification.ts";
import { esDate, esTime } from "./es-speak.ts";
import { changeToSpeech } from "./reservation-change.ts";
import { runIntents } from "./call-legs.ts";
import { type GuestCallContext, runCallbackRetry, runReminder } from "./call-leg-guest.ts";
import { runCancelNotice } from "./call-leg-notice.ts";
import { NOT_BOOKED_STATES } from "./reservation-call-outcome.ts";
import { asLog, firstCallOfRound } from "./call-log.ts";
import { callsAllowed } from "./reservation-retry.ts";
import { offersNotTaken } from "./call-launch-gates.ts";

// intent: "book" (default) = the two-leg booking run · "callback_retry" =
// re-ring the guest on a still-live verdict (leg 3) · "cancel_notice" = tell
// the side that DIDN'T cancel (legs 5/6, notice_kind picks a1-place/a2-guest).
export type Intent = "book" | "callback_retry" | "cancel_notice" | "reminder";

export type PlaceRow = {
  name?: string | null;
  photos?: unknown;
  phone?: string | null;
  reservation_target?: string | null;
  hours?: unknown;
  lng?: number | null;
  timezone?: string | null;
};

/** The ticket columns the launchers read (the handler's select). */
export type TicketRow = {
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
  /** The guest call's, the notice's and the reminder's logs (MESITA-5562). */
  callback_log?: unknown;
  notice_log?: unknown;
  reminder_log?: unknown;
  alternatives: unknown;
  reported_verdict: string | null;
  /** "When you're booked: App + call me" (MESITA-4187). */
  confirm_notify?: string | null;
  /** "If we can't book you: App + call me" (MESITA-4188, MESITA-5920). */
  consumer_notify?: string | null;
  /** Who called the table off (consumer · business · agent), or null. */
  cancelled_by?: string | null;
  /** A change the place asked for and the guest did not take (MESITA-4073). */
  change_reserved_at: string | null;
  change_party_size: number | null;
};

/**
 * Every call leg of a ticket writes under the ticket's one run_id, so a leg
 * that claims while another is dialing or on the line would rotate it and
 * strand the other (MESITA-6188). A leg's claim therefore carries guards that
 * refuse it while any OTHER leg is in flight; the leg stays waiting and the
 * cron wakes it again once the line is free. The booking claim is not guarded
 * here: it supersedes a guest call by design.
 */
const IN_FLIGHT: Record<"attempts_state" | "callback_state" | "notice_state" | "reminder_state", string> = {
  attempts_state: "running",
  callback_state: "calling",
  notice_state: "running",
  reminder_state: "calling",
};
function otherLegsIdle(own: keyof typeof IN_FLIGHT): FlatGuard[] {
  return (Object.keys(IN_FLIGHT) as Array<keyof typeof IN_FLIGHT>)
    .filter((field) => field !== own)
    .map((field) => ({ field, op: "neq" as const, v: IN_FLIGHT[field] }));
}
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
    placeId,
    placeTz,
    businessNumber,
    consumerNumber,
    bookerAgentId,
    confirmerAgentId,
    runId,
    modificationOfIso,
    legVars,
  } = ctx;
  const kind = r.notice_kind as NoticeKind;
  // change_declined tells the PLACE the guest kept the original table
  // (MESITA-4073), offer_taken which offered time the guest took
  // (MESITA-5918); only guest_cancel rings the guest.
  const placeSide = kind !== "guest_cancel";
  const toNumber = placeSide ? businessNumber : consumerNumber;
  // A guest with no phone is told in the app, like any other news: nothing
  // failed, so nothing lands on Needs attention (MESITA-7158).
  if (!toNumber && !placeSide) {
    await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: { notice_state: "skipped", notice_next_at: null, last_call_state: "cancel notice (guest) — no phone on the account; told in the app" },
    });
    return json({ ok: true, skipped: "guest has no phone" });
  }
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
  // cron-reservations-retry).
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
  const { data: claimed } = await claimNoticeLeg(admin, reservationId, noticeClaimValidated.patch, otherLegsIdle("notice_state"));
  if (!claimed?.length) return json({ ok: true, skipped: "notice already claimed, or another leg is calling" });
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
      priorLog: asLog(r.notice_log),
      outageRetries: typeof r.outage_retries === "number" ? r.outage_retries : 0,
      toNumber,
      agentId: placeSide ? bookerAgentId : confirmerAgentId,
      legVars: noticeLegVars,
      placeTz,
      reservedAtIso: r.reserved_at,
      projectId: placeId,
      placeCallCap: cfg.limits.placeCallsPerPlacePerDay,
      placeContext: kind === "change_declined"
        ? "change_declined"
        : kind === "offer_taken"
        ? "offer_taken"
        : offerRelease
        ? "offer_release"
        : "cancellation",
      // The change the guest did not take rides venue_alternatives, spoken;
      // after a pick, the offers the guest left (the taken one is the
      // ticket's own date and time).
      alternativesText: kind === "change_declined"
        ? changeToSpeech(r, placeTz)
        : kind === "offer_taken"
        ? alternativesToSpeech(offersNotTaken(r.alternatives, r.reserved_at, placeTz))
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
    guards: otherLegsIdle("callback_state"),
    select: "id",
  });
  if (!callbackClaim.ok || !callbackClaim.row) {
    return json({ ok: true, skipped: "callback already claimed, or another leg is calling" });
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
      priorLog: asLog(r.callback_log),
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
    guards: otherLegsIdle("reminder_state"),
    select: "id",
  });
  if (!reminderClaim.ok || !reminderClaim.row) {
    return json({ ok: true, skipped: "reminder already claimed, or another leg is calling" });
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
      priorLog: asLog(r.reminder_log),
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
  // Set by the round's first call: one more when it found the place closed
  // (reservation-retry.ts). This is that call when none has rung yet.
  const first = firstCallOfRound(asLog(r.attempts));
  const attemptsPlanned = callsAllowed(place?.hours ?? null, placeTz, first ?? new Date(), cfg.retry.maxAttempts);
  // Claim the booking run compare-and-swap style: only ONE engine may flip a
  // non-running pending ticket to running (a read-then-write would let two
  // concurrent invokes both pass the gate and double-dial the place). The
  // claim rotates run_id — every background write is guarded by it.
  // Routed through validateReservationPatch directly (not the writeReservation
  // door — this update's `.or(...)` filter is a shape the door doesn't model;
  // see reservation-doc.ts's header and the same idiom in
  // cron-reservations-retry).
  const bookClaimValidated = validateReservationPatch({
    attempts_state: "running",
    run_id: runId,
    claimed_at: new Date().toISOString(),
    next_attempt_at: null,
    // How many calls this round gets, read at every wake: a ticket parked
    // before the number changed follows the new one (MESITA-5563).
    attempts_planned: attemptsPlanned,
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
  const { data: bookClaim } = await claimBookingLeg(admin, reservationId, bookClaimValidated.patch);
  if (!bookClaim?.length) {
    return json({ ok: true, skipped: "booking already claimed" });
  }

  runInBackground(
    runIntents({
      admin,
      reservationId,
      attemptsPlanned,
      retry: cfg.retry,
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
      consumerNotify: typeof r.consumer_notify === "string" ? r.consumer_notify : null,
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
// hands the leg runner (call-legs.ts, call-leg-*.ts) to the background task.
export const LAUNCH: Record<Intent, (ctx: LaunchCtx) => Promise<Response>> = {
  cancel_notice: launchCancelNotice,
  callback_retry: launchCallbackRetry,
  reminder: launchReminder,
  book: launchBook,
};

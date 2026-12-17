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
import { runCancelNotice } from "./call-leg-notice.ts";
import { asLog, firstCallOfRound } from "./call-log.ts";
import { callsAllowed } from "./reservation-retry.ts";
import { offersNotTaken } from "./call-launch-gates.ts";

// intent: "book" (default) = the two-leg booking run · "cancel_notice" = tell
// the place about a cancel, a release, a kept table or a taken offer (leg 5).
// Both ring the place with a1; Mesita calls no guest (MESITA-7295).
export type Intent = "book" | "cancel_notice";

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
  call_attempts: unknown;
  outage_retries: unknown;
  attempts: unknown;
  /** The notice's log (MESITA-5562). */
  notice_log?: unknown;
  alternatives: unknown;
  reported_verdict: string | null;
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
 * cron wakes it again once the line is free.
 */
const IN_FLIGHT: Record<"attempts_state" | "notice_state", string> = {
  attempts_state: "running",
  notice_state: "running",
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
  runId: string;
  modificationOfIso: string | null;
  legVars: ReservationLegVars;
};

// Leg 5 · claim the owed notice, then ring the place in the background.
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
    bookerAgentId,
    runId,
    modificationOfIso,
    legVars,
  } = ctx;
  // change_declined tells the place the guest kept the original table
  // (MESITA-4073), offer_taken which offered time the guest took
  // (MESITA-5918).
  const kind = r.notice_kind as NoticeKind;
  const toNumber = businessNumber;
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
      agentId: bookerAgentId,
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
    // as this run's outcome.
    reported_verdict: null,
    reported_time: null,
    confirmed_terms: null,
    // 'running' spans dialing AND the placed call; the id is set only once
    // this run's call is placed (reservation-call-outcome.ts joins on it).
    last_conversation_id: null,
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
  book: launchBook,
};

// internal-reservation-call-place · the launchers (MESITA-5448).
//
// Everything the engine does after its door and body check: loads the ticket,
// gates the intent, resolves numbers and agents, then one launch<Intent> per
// errand claims the ticket and hands a leg runner (call-legs.ts, call-leg-*.ts) to the background.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { runInBackground } from "../core/background.ts";
import {
  readReservationsConfig,
  type ReservationsCallConfig,
} from "./reservations-config.ts";
import { reservationAgentId, resolveElevenLabsKey } from "../integrations/elevenlabs/elevenlabs.ts";
import {
  alternativesToSpeech,
  normalizeAlternatives,
  type PlaceAlternative,
} from "./reservation-alternatives.ts";
import { placeLocalDate, placeLocalTime } from "./agent-tools.ts";
import { type ReservationLegVars, seatingEs, windowEdges } from "./reservation-legs.ts";
import { claimBookingLeg, claimNoticeLeg, readTicket, type FlatGuard, writeReservation } from "./reservation-doc.ts";
import { type NoticeKind, owedNotice, type ReservationAttempt, type ReservationPatch } from "./reservation-shape.ts";
import { validateReservationPatch } from "./reservation-validate.ts";
import { rowPlaceId } from "../places/place-id.ts";
import { notifyReservationOutcome } from "./reservation-notification.ts";
import { esDate, esTime } from "./es-speak.ts";
import { PLACE_ZONE_COLUMNS, placeZone } from "../core/local-time.ts";
import { type GuestNameParts, ticketGuestName } from "./reservation-guest-name.ts";
import { endAtDeadEnd } from "./reservation-dead-end.ts";
import { changeToSpeech } from "./reservation-change.ts";
import { dialNumber } from "./place-reservable.ts";
import { loadPlaceNotes, notesForCall } from "../places/place-notes.ts";
import { runIntents } from "./call-legs.ts";
import { type GuestCallContext, runCallbackRetry, runReminder } from "./call-leg-guest.ts";
import { runCancelNotice } from "./call-leg-notice.ts";
import { cancelOwedAfter, NOT_BOOKED_STATES } from "./reservation-call-outcome.ts";
import { asLog } from "./call-log.ts";
import { deferToCallableHour } from "./reservation-callback.ts";
import { readPlaces } from "../places/place-read.ts";

// intent: "book" (default) = the two-leg booking run · "callback_retry" =
// re-ring the guest on a still-live verdict (leg 3) · "cancel_notice" = tell
// the side that DIDN'T cancel (legs 5/6, notice_kind picks a1-place/a2-guest).
export type Intent = "book" | "callback_retry" | "cancel_notice" | "reminder";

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

/**
 * The place's offers the guest did NOT take (MESITA-5918): the chosen one is
 * the ticket's own time now (the pick moved reserved_at onto it). An offer
 * with no date is on the day the ticket had when it was offered, which the
 * pick overwrote. So a dated offer is the taken one when its date and time
 * are the ticket's; a dateless one at the ticket's time is the taken one
 * only when no dated offer was (MESITA-5944): taking a dated D2 20:00 leaves
 * a dateless D1 20:00 untaken, and a1 tells the place to release it.
 */
export function offersNotTaken(
  alternatives: unknown,
  reservedAtIso: string,
  zone: string,
): PlaceAlternative[] {
  const day = placeLocalDate(reservedAtIso, zone);
  const time = placeLocalTime(reservedAtIso, zone);
  const offers = normalizeAlternatives(alternatives);
  const datedTaken = offers.some((a) => a.date === day && a.time === time);
  return offers.filter((a) =>
    a.time !== time || (a.date ? a.date !== day : datedTaken)
  );
}

/** Whether the engine rings the owed notice now, or why not (the gate the
 *  cancel_notice intent applies before it claims the notice). */
export function noticeGate(
  state: string,
  noticeKind: string | null,
): { ring: true } | { ring: false; why: string; moot?: boolean } {
  // The two notices about a LIVE table: the guest kept the original
  // (change_declined, MESITA-4073) or took one of the place's offered times
  // (offer_taken, MESITA-5918). Moot once the table is not confirmed;
  // on a cancelled one the engine first turns it into the cancel notice the
  // cancel owed (cancelNoticeInstead, MESITA-5927).
  if (noticeKind === "change_declined" || noticeKind === "offer_taken") {
    return state === "confirmed"
      ? { ring: true }
      : { ring: false, why: `reservation is ${state} — the ${noticeKind} notice is moot`, moot: true };
  }
  if (state === "pending" || state === "confirmed") {
    return { ring: false, why: `reservation is ${state} — no notice while live` };
  }
  if (noticeKind !== "place_cancel" && noticeKind !== "guest_cancel") {
    return { ring: false, why: "no cancellation notice owed", moot: true };
  }
  return { ring: true };
}

/** A notice that is waiting to be rung, not dialing: the only ones the engine
 *  may claim (claimNoticeLeg) or turn into another. */
const NOTICE_WAITING = ["pending", "scheduled"];

/**
 * A notice about a live table (change_declined, offer_taken) waiting on a
 * ticket that is now cancelled (MESITA-5927): the cancel landed while it was
 * claimed, so it could not arm its own notice (MESITA-5919), and the reaper
 * put the claim back unplaced, with no outcome to arm it (MESITA-5925). The
 * engine turns it into the cancel notice the cancel owed — the place when the
 * guest walked away, the guest when the place called it off — pending,
 * attempts 0, in one write guarded on what was read: the ticket still
 * cancelled, the notice still the same kind and still waiting. null = no
 * cancel owed instead.
 */
function cancelNoticeInstead(
  t: { state: string; notice_kind: string | null; cancelled_by?: string | null },
): {
  kind: "place_cancel" | "guest_cancel";
  patch: ReservationPatch;
  match: Record<string, string>;
  guards: FlatGuard[];
} | null {
  const owed = cancelOwedAfter(t);
  if (!owed) return null;
  return {
    kind: owed,
    patch: {
      ...owedNotice(owed),
      // A pick's notice never placed (MESITA-5945): the place still holds
      // every time it offered, the taken one included, so the cancel frees
      // them all (offer_release) instead of the taken time alone.
      ...(t.notice_kind === "offer_taken" && owed === "place_cancel"
        ? { reported_verdict: "counter_offer" as const }
        : {}),
      last_call_state: `the ${t.notice_kind} notice was never placed and the table was cancelled meanwhile; ${
        owed === "place_cancel" ? "the place" : "the guest"
      } is owed the cancel notice`,
    },
    match: { state: "cancelled", notice_kind: String(t.notice_kind) },
    guards: [{ field: "notice_state", op: "in", v: NOTICE_WAITING }],
  };
}

/** The last ten digits: one number, however it was spelled. */
function phoneKey(v: unknown): string {
  return typeof v === "string" ? v.replace(/\D/g, "").slice(-10) : "";
}

/**
 * A release owed after a1 reported the line is not the place (MESITA-5924:
 * a move that reached a wrong number still owes the old table's release) is
 * never dialled to the number that just proved wrong (MESITA-5945): that call
 * tells nobody, and its "delivered" would hide a table the place still holds.
 * The notice goes to failed instead, so Admin › Logs › Needs attention shows
 * it, guarded on what was read (still a waiting place_cancel). A number that
 * changed since (the wrong-number Google refetch found another) is not the
 * wrong one: the release rings it. null = ring as usual.
 */
export function wrongLineStop(
  r: { notice_kind: string | null; reported_verdict: string | null; place_phone?: unknown },
  dial: string,
): { why: string; patch: ReservationPatch; match: Record<string, string>; guards: FlatGuard[] } | null {
  if (r.notice_kind !== "place_cancel" || r.reported_verdict !== "wrong_number") return null;
  const wrong = phoneKey(r.place_phone);
  if (wrong && wrong !== phoneKey(dial)) return null;
  const why = `the place's number ${dial || "(none)"} proved a wrong number on the last call — release not dialled; needs attention`;
  return {
    why,
    patch: { notice_state: "failed", notice_next_at: null, last_call_state: `cancel notice (place) — ${why}`.slice(0, 200) },
    match: { notice_kind: "place_cancel" },
    guards: [{ field: "notice_state", op: "in", v: NOTICE_WAITING }],
  };
}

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
  const kind = r.notice_kind as NoticeKind;
  // change_declined tells the PLACE the guest kept the original table
  // (MESITA-4073), offer_taken which offered time the guest took
  // (MESITA-5918); only guest_cancel rings the guest.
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
      placeHours: place?.hours ?? null,
      placeTz,
      reservedAtIso: r.reserved_at,
      projectId: placeId,
      placeCallCap: cfg.limits.placeCallsPerPlacePerDay,
      guestNotify,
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
    // The protocol's maximum, read at every wake: a ticket parked before the
    // number changed follows the new one (MESITA-5563).
    attempts_planned: cfg.retry.maxAttempts,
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
      attemptsPlanned: cfg.retry.maxAttempts,
      expireBeforeMinutes: cfg.retry.expireBeforeMinutes,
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
const LAUNCH: Record<Intent, (ctx: LaunchCtx) => Promise<Response>> = {
  cancel_notice: launchCancelNotice,
  callback_retry: launchCallbackRetry,
  reminder: launchReminder,
  book: launchBook,
};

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
        "no_number",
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

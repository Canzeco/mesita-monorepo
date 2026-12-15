// internal-reservation-call-place · the leg runners (moved from the
// function folder, MESITA-5448).
//
// Everything that runs AFTER the HTTP response, inside the background task:
// the booking call (leg 1), the guest call (legs 2/3), the cancellation
// notice (legs 5/6) and the reminder (leg 7). call-launch.ts validates, claims the
// ticket (rotating run_id) and hands one of these to runInBackground. Every
// ticket write here is guarded by that run_id.
//
// A runner PLACES one call, saves its conversation_id on the ticket and
// returns (MESITA-3618). It never watches the call: how the call ended
// arrives by message — webhook-elevenlabs-post-call, or the cron's read of a
// call still owed, once per sweep — and _shared/reservations/reservation-call-outcome.ts
// applies it. A placed call is never redialed by a crash.
//
// Every leg keeps one log row per call (MESITA-5562, call-log.ts): a placed
// call opens a row here and the outcome door closes it; a call the provider
// refused, or one placed with no id to follow, is one closed row. A call our
// own outage kept from being placed never rang and leaves no row.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  consumerFromNumber,
  placeOutboundCall,
  reservationFromNumber,
  resolveElevenLabsKey,
  resolvePhoneNumberId,
} from "../integrations/elevenlabs/elevenlabs.ts";
import { atOrAfterOpening, lateTryNote, nextAttemptAt, tryInTime } from "./reservation-retry.ts";
import { deferToCallableHour, nextGuestCallAt, spentLadderPatch } from "./reservation-callback.ts";
import { beforeTable } from "./call-outcome-booking.ts";
import { hadUnreadCall, unreadCallNote } from "./call-result.ts";
import { readListed, readReservable } from "./place-reservable.ts";
import { REMINDER_MAX_ATTEMPTS, reminderParkPatch } from "./reservation-reminder.ts";
import {
  classifyPlacementFailure,
  noticeNextAt,
  outageRetryAt,
  placeCallDay,
} from "./reservation-run.ts";
import { legDynamicVariables, type ReservationLegVars } from "./reservation-legs.ts";
import { writeReservation } from "./reservation-doc.ts";
import { type NoticeKind, owedNotice, type ReservationAttempt, type ReservationPatch } from "./reservation-shape.ts";
import type { ReservationOutcome } from "./reservation-notification.ts";
import {
  type DeadEnd,
  type DeadEndIo,
  endAtDeadEnd,
  notBookedCall,
  type NotBookedGuest,
} from "./reservation-dead-end.ts";
import { capInPlace, failedEntry, nextRowNumber, openEntry, thisRound } from "./call-log.ts";

/** Closes a booking row that ended where it was placed. */
function closeAtPlacement(entry: ReservationAttempt, outcome: string): void {
  entry.ended_at = new Date().toISOString();
  entry.duration_secs = null;
  entry.outcome = outcome.slice(0, 200);
  entry.summary = null;
}

// Thrown by a guarded write whose run was orphaned (reschedule / cancel /
// console action rotated run_id). The runner must STOP — its ticket moved on,
// and a placed call can't be recalled, so the check happens before dialing.
export class OrphanedRunError extends Error {
  constructor() {
    super("run orphaned — run_id rotated");
  }
}

// Guarded ticket write: lands only while `runId` still owns the row. Zero
// rows affected (PGRST116) = another actor rotated run_id → abort the whole
// runner. Routed through the reservation write door (MESITA-1280) — id + a
// single `.eq()` match is exactly the shape `writeReservation` models.
// Only a lost guard means the run is orphaned: any other failure (a database
// hiccup after the call was placed) is retried a few times and, if it still
// fails, thrown as a plain error with the conversation id logged, so the
// runner never mistakes it for a lost run and never dials a second time
// (MESITA-6188).
const GUARDED_WRITE_DELAYS_MS = [250, 750];

function conversationIdOf(patch: Record<string, unknown>): string | null {
  for (const k of ["last_conversation_id", "callback_conversation_id", "notice_conversation_id", "reminder_conversation_id"]) {
    if (typeof patch[k] === "string") return patch[k] as string;
  }
  return null;
}

export async function guardedRecord(
  admin: SupabaseClient,
  reservationId: string,
  runId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  let lastError = "";
  for (let i = 0; i <= GUARDED_WRITE_DELAYS_MS.length; i++) {
    const result = await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: patch as ReservationPatch,
      match: { run_id: runId },
      select: "id",
    });
    if (result.ok && result.row) return;
    if (result.ok || result.code === "PGRST116") throw new OrphanedRunError();
    lastError = result.error;
    if (i < GUARDED_WRITE_DELAYS_MS.length) {
      await new Promise((r) => setTimeout(r, GUARDED_WRITE_DELAYS_MS[i]));
    }
  }
  console.error(
    `[reservation-call] guarded write failed for ${reservationId}` +
      ` (conversation ${conversationIdOf(patch) ?? "none"}): ${lastError}`,
  );
  throw new Error(`guarded write failed: ${lastError}`);
}

// Per-place daily place-call meter (abuse guard): atomic bump, returns the
// count AFTER this call. The day is the PLACE's (MESITA-3626). Failure to
// count must never block a call — the meter is a guard, not a ledger.
async function bumpPlaceCalls(
  admin: SupabaseClient,
  projectId: string,
  placeTz: string,
): Promise<number | null> {
  const { data, error } = await admin.rpc("reservation_call_counter_bump", {
    pid: projectId,
    local_day: placeCallDay(placeTz),
  });
  if (error) {
    console.error(`[reservation-call] place-call counter failed: ${error.message}`);
    return null;
  }
  return typeof data === "number" ? data : null;
}

// Takes back one count of the place-call meter for a call that never rang
// (not placed, or no line to place it on): the meter counts calls that rang,
// not tries (MESITA-6188). Best effort: the meter is a guard, not a ledger.
async function releasePlaceCall(
  admin: SupabaseClient,
  projectId: string,
  placeTz: string,
): Promise<void> {
  const { error } = await admin.rpc("reservation_call_counter_release", {
    pid: projectId,
    local_day: placeCallDay(placeTz),
  });
  if (error) console.error(`[reservation-call] place-call counter release failed: ${error.message}`);
}

// One line per audience: the place leg dials from the business line, the guest
// leg from the consumer line. The business line is required; the consumer line
// degrades to the business one rather than dropping a call that may matter.
async function resolveLines(
  key: string,
): Promise<{ ok: true; placeLineId: string; guestLineId: string } | { ok: false; error: string }> {
  const phoneRes = await resolvePhoneNumberId(key, reservationFromNumber());
  if (!phoneRes.ok) return { ok: false, error: phoneRes.error };
  let guestLineId = phoneRes.id;
  const consumerLine = consumerFromNumber();
  if (consumerLine !== reservationFromNumber()) {
    const consumerRes = await resolvePhoneNumberId(key, consumerLine);
    if (consumerRes.ok) {
      guestLineId = consumerRes.id;
    } else {
      console.error(
        `[reservation-call] consumer line ${consumerLine} unresolved, ` +
          `falling back to the business line: ${consumerRes.error}`,
      );
    }
  }
  return { ok: true, placeLineId: phoneRes.id, guestLineId };
}

// Leg 2/3 · business → consumer — ONE Confirmer call to the human, plus the
// retry ladder (docs/voice-agent/reservation-calls.md step 3): a missed call parks
// callback_state='scheduled' + callback_next_attempt_at per nextGuestCallAt
// (+10 min, then +1 h, cap 3, quiet hours 09:00–22:00 place-local, nothing
// within 30 min of the slot) and the retry cron re-fires this engine with
// intent "callback_retry". Past the ladder the app is the fallback — never a
// fourth ring.
/** Why a2 rings the guest on leg 3 (not_booked: MESITA-4188). */
export type GuestCallContext = "confirmation" | "counter_offer" | "not_booked";

async function callGuest(input: {
  admin: SupabaseClient;
  reservationId: string;
  runId: string;
  key: string;
  /** null = the lines did not resolve (lineError says why): park, don't end. */
  phoneNumberId: string | null;
  lineError?: string;
  context: GuestCallContext;
  alternativesText: string;
  consumerNumber: string;
  confirmerAgentId: string;
  legVars: ReservationLegVars;
  /** Guest calls already placed for this errand (ladder position). */
  attemptsDone: number;
  /** The guest call's log so far; this call adds its row. */
  priorLog: ReservationAttempt[];
  outageRetries: number;
  placeTz: string;
  reservedAtIso: string;
  /** MESITA-787 — app = skip a2; ticket is the notification. */
  guestNotify: "call" | "app";
}): Promise<void> {
  const { admin, reservationId } = input;
  const record = (patch: Record<string, unknown>) =>
    guardedRecord(admin, reservationId, input.runId, patch);
  const label = input.context === "confirmation"
    ? "confirmed"
    : input.context === "not_booked"
    ? "not booked"
    : "counter-offer";
  if (input.guestNotify === "app") {
    await record({
      callback_state: "skipped",
      callback_next_attempt_at: null,
      // Plain place confirm: in-app state IS the ack. Counter-offers stay
      // open for the guest to pick an alternative in the app.
      ...(input.context === "confirmation"
        ? { consumer_confirmed_at: new Date().toISOString() }
        : {}),
      last_call_state: `${label} — guest prefers app-only; no call`,
    });
    return;
  }
  if (!input.consumerNumber) {
    await record({
      callback_state: "skipped",
      callback_next_attempt_at: null,
      last_call_state: `${label} — no guest number for the callback`,
    });
    return;
  }
  const n = input.attemptsDone + 1;
  // Park the next ladder rung, or go quiet for good once the ladder is spent.
  // `result` is the log row's code for the call that just failed.
  const parkOrGiveUp = async (failNote: string, result: string) => {
    const next = nextGuestCallAt(
      n,
      input.placeTz,
      input.reservedAtIso ? new Date(input.reservedAtIso) : null,
    );
    // Spent ladder: terminal `failed`, the reason rides in last_call_state.
    const patch: Record<string, unknown> = next
      ? {
        callback_attempts: n,
        callback_state: "scheduled",
        callback_next_attempt_at: next.at.toISOString(),
        last_call_state: `${label} — ${failNote} — ${next.reason}`.slice(0, 200),
      }
      : { ...spentLadderPatch(n, label, failNote) };
    await record({
      ...patch,
      callback_log: failedEntry(input.priorLog, result, String(patch.last_call_state ?? failNote)),
    });
  };
  // A platform failure (quota, 5xx) parks on the OUTAGE clock and does NOT
  // consume a ladder rung — the guest never even heard a ring.
  const outagePark = async (why: string) => {
    const next = outageRetryAt(input.outageRetries);
    if (next) {
      await record({
        outage_retries: input.outageRetries + 1,
        callback_state: "scheduled",
        callback_next_attempt_at: next.at.toISOString(),
        last_call_state: `${label} — ${why} — ${next.reason}`.slice(0, 200),
      });
    } else {
      await record({
        callback_state: "failed",
        callback_next_attempt_at: null,
        last_call_state: `${label} — ${why} — platform outage persisted; needs attention`
          .slice(0, 200),
      });
    }
  };
  if (!input.phoneNumberId) {
    // Our platform's trouble, not the guest's: the outage clock, no rung spent
    // (MESITA-6188).
    await outagePark(`line resolution failed: ${input.lineError ?? "unknown"}`);
    return;
  }
  const call = await placeOutboundCall(input.key, {
    agentId: input.confirmerAgentId,
    agentPhoneNumberId: input.phoneNumberId,
    toNumber: input.consumerNumber,
    dynamicVariables: legDynamicVariables(input.legVars, {
      callContext: input.context,
      placeAlternatives: input.alternativesText,
    }),
  });
  if (!call.ok) {
    if (classifyPlacementFailure(call.httpStatus) === "platform") {
      await outagePark(`guest call not placed (HTTP ${call.httpStatus ?? "network"})`);
    } else {
      await parkOrGiveUp(`guest call failed: ${call.error}`, `placement failed: ${call.error}`);
    }
    return;
  }
  if (!call.conversationId) {
    // No id = no way to learn how it ended; count it as a missed rung.
    await parkOrGiveUp("guest call placed without a conversation id", "unknown");
    return;
  }
  // Placed. How it ended arrives by message (_shared/reservations/reservation-call-outcome.ts).
  await record({
    callback_state: "ringing",
    callback_conversation_id: call.conversationId,
    callback_log: openEntry(input.priorLog, call.conversationId),
    last_call_state: `${label} — calling the guest`,
  });
}

// Leg 3 resume — the cron woke a parked callback; same call, next rung.
export async function runCallbackRetry(input: {
  admin: SupabaseClient;
  reservationId: string;
  runId: string;
  key: string;
  context: GuestCallContext;
  alternativesText: string;
  consumerNumber: string;
  confirmerAgentId: string;
  legVars: ReservationLegVars;
  attemptsDone: number;
  priorLog: ReservationAttempt[];
  outageRetries: number;
  placeTz: string;
  reservedAtIso: string;
  guestNotify: "call" | "app";
}): Promise<void> {
  try {
    const lines = await resolveLines(input.key);
    await callGuest(
      lines.ok
        ? { ...input, phoneNumberId: lines.guestLineId }
        : { ...input, phoneNumberId: null, lineError: lines.error },
    );
  } catch (e) {
    if (e instanceof OrphanedRunError) return; // ticket moved on — stop quietly
    console.error(`[reservation-call] callback retry crashed: ${e}`);
  }
}

// Leg 7 · reminder — a2, ~3 h before a confirmed slot. Cap 1, never retried
// (docs/voice-agent/retry-protocol.md). Quiet hours are NEVER waived. Platform outages
// still park on the outage clock without charging the one attempt.
export async function runReminder(input: {
  admin: SupabaseClient;
  reservationId: string;
  runId: string;
  key: string;
  consumerNumber: string;
  confirmerAgentId: string;
  legVars: ReservationLegVars;
  /** The reminder's log so far; this call adds its row. */
  priorLog: ReservationAttempt[];
  outageRetries: number;
  reservedAtIso: string;
  placeTz: string;
  guestNotify: "call" | "app";
  reminderEnabled: boolean;
}): Promise<void> {
  const { admin, reservationId } = input;
  const record = (patch: Record<string, unknown>) =>
    guardedRecord(admin, reservationId, input.runId, patch);
  try {
    if (input.guestNotify === "app") {
      await record({
        reminder_state: "skipped",
        reminder_at: null,
        last_call_state: "reminder — guest prefers app-only; no call",
      });
      return;
    }
    // Knob-off after a race with cron: restore the park. Never skip-then-lose
    // the timestamp — flipping ON must still cover this held table.
    if (!input.reminderEnabled) {
      const reservedAt = input.reservedAtIso ? new Date(input.reservedAtIso) : null;
      await record({
        ...reminderParkPatch(input.placeTz, reservedAt, input.guestNotify),
        last_call_state: "reminder — operator knob off; park kept",
      });
      return;
    }
    const reservedAt = input.reservedAtIso ? new Date(input.reservedAtIso) : null;
    const cutoff = reservedAt ? reservedAt.getTime() - 30 * 60_000 : 0;
    if (!reservedAt || Date.now() > cutoff) {
      await record({
        reminder_state: "skipped",
        reminder_at: null,
        last_call_state: "reminder skipped — past the 30 min cutoff (or no slot)",
      });
      return;
    }
    if (!input.consumerNumber) {
      await record({
        reminder_state: "skipped",
        reminder_at: null,
        last_call_state: "reminder — no guest number",
      });
      return;
    }
    const outagePark = async (why: string) => {
      const next = outageRetryAt(input.outageRetries);
      if (next) {
        // The guest's quiet hours hold on the outage clock too (MESITA-6188).
        const at = deferToCallableHour(next.at, input.placeTz).at;
        await record({
          outage_retries: input.outageRetries + 1,
          reminder_state: "scheduled",
          reminder_at: at.toISOString(),
          last_call_state: `reminder — ${why} — ${next.reason}`.slice(0, 200),
        });
      } else {
        await record({
          reminder_state: "failed",
          reminder_at: null,
          last_call_state: `reminder — ${why} — platform outage persisted; needs attention`
            .slice(0, 200),
        });
      }
    };
    const lines = await resolveLines(input.key);
    if (!lines.ok) {
      // Our platform's trouble, not the guest's: the outage clock, not an end.
      await outagePark(`line resolution failed: ${lines.error}`);
      return;
    }
    const call = await placeOutboundCall(input.key, {
      agentId: input.confirmerAgentId,
      agentPhoneNumberId: lines.guestLineId,
      toNumber: input.consumerNumber,
      dynamicVariables: legDynamicVariables(input.legVars, { callContext: "reminder" }),
    });
    if (!call.ok) {
      if (classifyPlacementFailure(call.httpStatus) === "platform") {
        await outagePark(`not placed (HTTP ${call.httpStatus ?? "network"})`);
      } else {
        const note = `reminder failed: ${call.error} — app is the fallback`.slice(0, 200);
        await record({
          reminder_attempts: REMINDER_MAX_ATTEMPTS,
          reminder_state: "skipped",
          reminder_at: null,
          reminder_log: failedEntry(input.priorLog, `placement failed: ${call.error}`, note),
          last_call_state: note,
        });
      }
      return;
    }
    if (!call.conversationId) {
      const note = "reminder placed without a conversation id — app is the fallback";
      await record({
        reminder_attempts: REMINDER_MAX_ATTEMPTS,
        reminder_state: "skipped",
        reminder_at: null,
        reminder_log: failedEntry(input.priorLog, "unknown", note),
        last_call_state: note,
      });
      return;
    }
    // Placed. How it ended arrives by message (_shared/reservations/reservation-call-outcome.ts).
    await record({
      reminder_state: "ringing",
      reminder_conversation_id: call.conversationId,
      reminder_log: openEntry(input.priorLog, call.conversationId),
      last_call_state: "reminder — calling the guest",
    });
  } catch (e) {
    if (e instanceof OrphanedRunError) return;
    console.error(`[reservation-call] reminder crashed: ${e}`);
  }
}

// Legs 5/6 · the cancellation notice — tell the side that DIDN'T cancel.
// place_cancel → a1 rings the place to release the held table (paced by the
// place's own hours, cap 2); guest_cancel → a2 rings the guest (guest ladder,
// cap 3). Delivery: a place-side voicemail counts (it's the place's own line);
// a GUEST voicemail does NOT — one more ladder rung fires before we claim the
// guest was told (eng-review 2026-08-04). Platform failures park on the
// outage clock without consuming notice attempts. Exhausted → 'failed',
// visible in the admin needs-attention filter.
export async function runCancelNotice(input: {
  admin: SupabaseClient;
  reservationId: string;
  runId: string;
  key: string;
  kind: NoticeKind;
  attemptsDone: number;
  /** The notice's log so far; this call adds its row. */
  priorLog: ReservationAttempt[];
  outageRetries: number;
  toNumber: string;
  agentId: string;
  legVars: ReservationLegVars;
  placeHours: unknown;
  placeTz: string;
  reservedAtIso: string;
  projectId: string;
  placeCallCap: number;
  guestNotify: "call" | "app";
  /** Place side only: "offer_release" frees the options the place held
   *  for an offer nobody took (MESITA-3630); "offer_taken" says which one
   *  the guest took and frees the rest (MESITA-5918); else "cancellation". */
  placeContext?: "cancellation" | "offer_release" | "change_declined" | "offer_taken";
  /** The offers, spoken — for "offer_release"; the ones left, for
   *  "offer_taken". */
  alternativesText?: string;
}): Promise<void> {
  const { admin, reservationId } = input;
  const record = (patch: Record<string, unknown>) =>
    guardedRecord(admin, reservationId, input.runId, patch);
  // change_declined and offer_taken are place-side too: a1 tells the place
  // the guest kept the original table (MESITA-4073) or which offered time
  // the guest took (MESITA-5918), paced like a release.
  const isPlaceSide = input.kind !== "guest_cancel";
  const paceKind = isPlaceSide ? "place_cancel" : "guest_cancel";
  const who = isPlaceSide ? "place" : "guest";
  // The note every step of this leg writes; a pick's notice says what it is.
  const label = input.kind === "offer_taken" ? "offer-taken notice (place)" : `cancel notice (${who})`;
  // guest_cancel wire kind = tell the GUEST the place cancelled (leg 6).
  if (!isPlaceSide && input.guestNotify === "app") {
    await record({
      notice_state: "skipped",
      notice_next_at: null,
      last_call_state: "cancel notice (guest) — guest prefers app-only; no call",
    });
    return;
  }
  // A place that was archived or closed since the ticket was made is never
  // rung (MESITA-6605): the notice is skipped, not paid for. A failed read
  // does not block the notice.
  if (isPlaceSide) {
    const listed = await readListed(admin, input.projectId);
    if (!listed.error && !listed.listed) {
      await record({
        notice_state: "skipped",
        notice_next_at: null,
        last_call_state: `${label} — the place is no longer listed; no call`.slice(0, 200),
      });
      return;
    }
  }
  const n = input.attemptsDone + 1;
  const reservedAt = input.reservedAtIso ? new Date(input.reservedAtIso) : null;
  // `result`, when a call was actually attempted, is its log row's code.
  const park = async (failNote: string, result?: string) => {
    const next = noticeNextAt(paceKind, n, input.placeHours, input.placeTz, reservedAt);
    const patch: Record<string, unknown> = next
      ? {
        notice_attempts: n,
        notice_state: "scheduled",
        notice_next_at: next.at.toISOString(),
        last_call_state: `${label} — ${failNote} — ${next.reason}`.slice(0, 200),
      }
      : {
        notice_attempts: n,
        notice_state: "failed",
        notice_next_at: null,
        last_call_state:
          `${label} NOT delivered after ${n} call${n === 1 ? "" : "s"} — needs attention`
            .slice(0, 200),
      };
    await record(
      result
        ? { ...patch, notice_log: failedEntry(input.priorLog, result, `${label} — ${failNote}`) }
        : patch,
    );
  };
  // Platform outage: the other side never heard a ring — retry on the outage
  // clock, attempt NOT charged. Budget spent → failed (badge-visible); a
  // cancelled ticket has no natural expiry, so the outage cap is the bound.
  const outagePark = async (why: string) => {
    const next = outageRetryAt(input.outageRetries);
    if (next) {
      await record({
        outage_retries: input.outageRetries + 1,
        notice_state: "scheduled",
        notice_next_at: next.at.toISOString(),
        last_call_state: `${label} — ${why} — ${next.reason}`.slice(0, 200),
      });
    } else {
      await record({
        notice_state: "failed",
        notice_next_at: null,
        last_call_state: `${label} — ${why} — outage persisted; needs attention`
          .slice(0, 200),
      });
    }
  };
  try {
    // A guest is not rung outside 09:00–22:00 (MESITA-4145); the cron wakes
    // the parked notice. A place's notice rings open or closed (MESITA-5009:
    // only the booking retries read opening hours, MESITA-5563).
    if (!isPlaceSide) {
      const quiet = deferToCallableHour(new Date(), input.placeTz);
      if (quiet.deferred) {
        await record({
          notice_state: "scheduled",
          notice_next_at: quiet.at.toISOString(),
          last_call_state: "cancel notice (guest) — waiting for 09:00".slice(0, 200),
        });
        return;
      }
    }
    if (isPlaceSide) {
      const calls = await bumpPlaceCalls(admin, input.projectId, input.placeTz);
      if (calls !== null && calls > input.placeCallCap) {
        await record({
          notice_state: "scheduled",
          notice_next_at: new Date(Date.now() + 6 * 3600_000).toISOString(),
          last_call_state:
            `${label} — daily place-call cap (${input.placeCallCap}) reached — deferred`
              .slice(0, 200),
        });
        return;
      }
    }
    const lines = await resolveLines(input.key);
    if (!lines.ok) {
      if (isPlaceSide) await releasePlaceCall(admin, input.projectId, input.placeTz);
      await park(`line resolution failed: ${lines.error}`);
      return;
    }
    const call = await placeOutboundCall(input.key, {
      agentId: input.agentId,
      agentPhoneNumberId: isPlaceSide ? lines.placeLineId : lines.guestLineId,
      toNumber: input.toNumber,
      // "cancelled_by_venue" and "offer_release" are wire keys the a2 / a1
      // prompts read (_shared/reservations/reservationist/); they change only with a sync.
      dynamicVariables: legDynamicVariables(input.legVars, {
        callContext: isPlaceSide ? (input.placeContext ?? "cancellation") : "cancelled_by_venue",
        placeAlternatives: isPlaceSide ? input.alternativesText ?? "" : "",
      }),
    });
    if (!call.ok) {
      if (isPlaceSide) await releasePlaceCall(admin, input.projectId, input.placeTz);
      if (classifyPlacementFailure(call.httpStatus) === "platform") {
        await outagePark(`not placed (HTTP ${call.httpStatus ?? "network"})`);
      } else {
        await park(`call failed: ${call.error}`, `placement failed: ${call.error}`);
      }
      return;
    }
    if (!call.conversationId) {
      await park("call placed without a conversation id", "unknown");
      return;
    }
    // Placed; notice_state stays 'running' until the outcome arrives by
    // message (_shared/reservations/reservation-call-outcome.ts).
    await record({
      notice_conversation_id: call.conversationId,
      notice_log: openEntry(input.priorLog, call.conversationId),
      last_call_state: `${label} — ringing`,
    });
  } catch (e) {
    if (e instanceof OrphanedRunError) return; // ticket moved on — stop quietly
    await writeReservation(admin, {
      mode: "update",
      id: reservationId,
      patch: {
        notice_state: "failed",
        notice_next_at: null,
        last_call_state: `${label} crashed: ${
          e instanceof Error ? e.message : "run crashed"
        }`.slice(0, 200),
      },
      match: { run_id: input.runId },
    });
  }
}

// Leg 1 — fires AFTER the HTTP response: places ONE booking call (the next
// intent) and returns once its conversation id is saved. A placement that
// fails parks the ticket for the cron; the call's outcome (and the guest call
// that follows a yes or a counter-offer) is applied by
// _shared/reservation-call-outcome.ts.
export async function runIntents(input: {
  admin: SupabaseClient;
  reservationId: string;
  attemptsPlanned: number;
  /** retry.expireBeforeMinutes: from try 3 on, a next try is parked only
   *  when it rings before this lead ahead of the table (MESITA-5640). */
  expireBeforeMinutes: number;
  /** Attempts already burned by earlier runs — this run resumes after them. */
  attemptsDone: number;
  /** Log carried across runs so the ticket keeps its full history. */
  priorAttempts: ReservationAttempt[];
  /** The place's weekly hours + zone — when the next try is allowed to fire. */
  placeHours: unknown;
  placeTz: string;
  /** The slot — the first call must ring at least 30 min before it. */
  reservedAtIso: string;
  businessNumber: string;
  bookerAgentId: string; // eleven-a1 (fallback: the original agent)
  legVars: ReservationLegVars;
  runId: string;
  projectId: string;
  outageRetries: number;
  placeCallCap: number;
  /** Old reserved_at when this run MODIFIES a confirmed booking (T3/eng-review). */
  modificationOfIso: string | null;
  /** "Reservation not possible": `call` is rung on an end without a table
   *  (a2's not_booked call, MESITA-5920). */
  consumerNotify: string | null;
  /** Writes the guest's Me › Notifications row; never throws. */
  notify: (outcome: ReservationOutcome) => Promise<void>;
}): Promise<void> {
  const { admin, reservationId, attemptsPlanned, legVars, notify } = input;
  // Prior runs' entries stay in the log; this run appends to them.
  const attempts: ReservationAttempt[] = [...input.priorAttempts];
  const record = (patch: Record<string, unknown>) =>
    guardedRecord(admin, reservationId, input.runId, patch);
  // Failed to book new terms while the place still HOLDS the old slot → the
  // old hold must be released (leg 5 through the reschedule door). The cron
  // sweeps the owed notice within a minute.
  const releaseOldHold = input.modificationOfIso
    ? owedNotice("place_cancel")
    : {};
  // Every dead end ends the ticket and tells the guest (MESITA-3619,
  // _shared/reservations/reservation-dead-end.ts) — never 'error' on a still-pending row.
  const deadEndIo: DeadEndIo = {
    write: async (patch) => {
      try {
        await record(patch);
        return true;
      } catch (e) {
        if (e instanceof OrphanedRunError) return false;
        throw e;
      }
    },
    notify,
  };
  // Every end without a table rings a guest who asked for a call (MESITA-5920);
  // `now` is read when each end is written.
  const guest = (): NotBookedGuest => ({
    consumerNotify: input.consumerNotify,
    zone: input.placeTz,
    reservedAt: input.reservedAtIso,
  });
  const end = (d: DeadEnd, reason: string, extra: Record<string, unknown> = {}) =>
    endAtDeadEnd(deadEndIo, d, reason, { ...releaseOldHold, ...extra }, guest());
  const lead = input.expireBeforeMinutes;
  // Tries that rang or were placed, for the end note (MESITA-5640).
  let made = input.attemptsDone;
  try {
    // The first call rings now even when the place is closed (MESITA-5009).
    // The only stop here is the table's own time: nothing rings at or after it.
    if (!beforeTable(new Date(), input.reservedAtIso)) {
      await end("expired", "the table's time passed — not calling");
      return;
    }
    const reservable = await readReservable(admin, input.projectId);
    if (reservable.error) {
      await record({
        attempts_state: "scheduled",
        next_attempt_at: new Date(Date.now() + 15 * 60_000).toISOString(),
        last_call_state: `could not read the Reservations switch — ${reservable.error}`.slice(0, 200),
      });
      return;
    }
    if (!reservable.reservable) {
      await end("closed", "Reservations is off — not calling");
      return;
    }
    const key = await resolveElevenLabsKey();
    if (!key?.startsWith("sk_")) {
      await end("no_key", "no ELEVENLABS_KEY");
      return;
    }
    const lines = await resolveLines(key);
    if (!lines.ok) {
      // Our calling line, not the place: ride the outage clock like any
      // platform failure, and end the ticket once it is spent.
      // A retry that would ring past the give-up line is not parked: the
      // ticket ends now, as the outcome path ends it (MESITA-5851).
      const next = outageRetryAt(input.outageRetries);
      if (next && tryInTime(next.at, input.reservedAtIso, input.attemptsDone, lead)) {
        await record({
          outage_retries: input.outageRetries + 1,
          attempts_state: "scheduled",
          next_attempt_at: next.at.toISOString(),
          last_call_state: `line resolution failed: ${lines.error} — ${next.reason}`.slice(0, 200),
        });
      } else if (next) {
        await end(
          "expired",
          `line resolution failed: ${lines.error} — ${lateTryNote(next.at, input.reservedAtIso, lead)}`,
        );
      } else {
        await end("no_line", `line resolution failed: ${lines.error} — outage clock spent`);
      }
      return;
    }

    // Leg 1 · consumer → business — the booking intents.
    for (let n = input.attemptsDone + 1; n <= attemptsPlanned; n++) {
      // An earlier call was placed and never read, and no call since has
      // brought the place's answer: this one asks first whether the table
      // is already noted (MESITA-5561, MESITA-5619).
      // Only this round's calls count: one before a reschedule was about
      // other terms (MESITA-5654).
      const afterUnread = hadUnreadCall(thisRound(attempts));
      // The row's number is its place in the log, not the intent: a retry
      // after a killed call, or a round after a reschedule, never repeats one.
      const entry: ReservationAttempt = {
        n: nextRowNumber(attempts),
        started_at: new Date().toISOString(),
        conversation_id: null,
        result: "dialing",
      };
      // Not capped yet: the row may still be taken back (the two pops below),
      // and a call that never rang must not cost the log its oldest row. The
      // cap applies once the row stays (MESITA-5851).
      attempts.push(entry);
      made = n;
      await record({
        attempts,
        call_attempts: n,
        last_called_at: entry.started_at,
        last_call_state: `intent ${n}: dialing`,
      });

      // Per-place daily meter — booking calls and place notices share it.
      const meter = await bumpPlaceCalls(admin, input.projectId, input.placeTz);
      if (meter !== null && meter > input.placeCallCap) {
        attempts.pop(); // never rang — the entry must not count
        // Six hours on, or 30 minutes after the place next opens when it is
        // closed by then.
        const held = atOrAfterOpening(input.placeHours, input.placeTz, new Date(Date.now() + 6 * 3600_000));
        const paced = {
          at: held.at,
          reason: held.open === "closed" ? "next call 30 min after it opens" : "next call in 6 h",
        };
        // A held try past the give-up line is not parked (MESITA-5851).
        if (!tryInTime(paced.at, input.reservedAtIso, n - 1, lead)) {
          await end(
            "expired",
            `intent ${n}: daily place-call cap (${input.placeCallCap}) reached — ${
              lateTryNote(paced.at, input.reservedAtIso, lead)
            }`,
            { attempts, call_attempts: n - 1 },
          );
          return;
        }
        await record({
          attempts,
          call_attempts: n - 1,
          attempts_state: "scheduled",
          next_attempt_at: paced.at.toISOString(),
          last_call_state:
            `intent ${n}: daily place-call cap (${input.placeCallCap}) reached — ${paced.reason}`
              .slice(0, 200),
        });
        return;
      }

      const call = await placeOutboundCall(key, {
        agentId: input.bookerAgentId,
        agentPhoneNumberId: lines.placeLineId,
        toNumber: input.businessNumber,
        dynamicVariables: legDynamicVariables(
          afterUnread ? { ...legVars, placeNotes: unreadCallNote(legVars) } : legVars,
          { callContext: input.modificationOfIso ? "modification" : "booking" },
        ),
      });
      if (!call.ok) await releasePlaceCall(admin, input.projectId, input.placeTz);

      // OUR outage (quota, 5xx, network) is not the place's silence: the
      // attempt is uncharged and the ticket parks on the outage clock.
      if (!call.ok && classifyPlacementFailure(call.httpStatus) === "platform") {
        attempts.pop(); // never rang — the entry must not count
        const next = outageRetryAt(input.outageRetries);
        // A retry past the give-up line is not parked (MESITA-5851).
        if (next && tryInTime(next.at, input.reservedAtIso, n - 1, lead)) {
          await record({
            attempts,
            call_attempts: n - 1,
            outage_retries: input.outageRetries + 1,
            attempts_state: "scheduled",
            next_attempt_at: next.at.toISOString(),
            last_call_state:
              `intent ${n}: not placed (HTTP ${call.httpStatus ?? "network"}) — ${next.reason}`
                .slice(0, 200),
          });
        } else if (next) {
          await end(
            "expired",
            `intent ${n}: not placed (HTTP ${call.httpStatus ?? "network"}) — ${
              lateTryNote(next.at, input.reservedAtIso, lead)
            }`,
            { attempts, call_attempts: n - 1 },
          );
        } else {
          await end("outage", `intent ${n}: platform outage persisted — ended`, {
            attempts,
            call_attempts: n - 1,
          });
        }
        return;
      }
      // The row stays from here on: only now may the oldest give way.
      capInPlace(attempts);

      if (!call.ok) {
        entry.result = `placement failed: ${call.error}`.slice(0, 160);
        closeAtPlacement(entry, `intent ${n} failed: ${call.error}`);
        if (n < attemptsPlanned) {
          const next = nextAttemptAt(input.placeHours, input.placeTz, n);
          if (!tryInTime(next.at, input.reservedAtIso, n, lead)) {
            await end("expired", `intent ${n} failed and ${lateTryNote(next.at, input.reservedAtIso, lead)}`);
            return;
          }
          await record({
            attempts,
            attempts_state: "scheduled",
            next_attempt_at: next.at.toISOString(),
            last_call_state: `intent ${n} failed: ${call.error} — ${next.reason}`.slice(0, 200),
          });
          return;
        }
        await record({
          attempts,
          last_call_state: `intent ${n} failed: ${call.error}`.slice(0, 200),
        });
        continue;
      }

      if (!call.conversationId) {
        // No id = no way to learn how it ended, or whether the place picked
        // up. It counts as an unanswered attempt (MESITA-5561): the next one
        // is scheduled while attempts remain and the table's time has not
        // passed, and opens by asking whether the table is already noted.
        entry.result = "unknown";
        closeAtPlacement(entry, `intent ${n}: placed without a conversation id`);
        console.error(`[reservation-call] ${reservationId} intent ${n}: placed without a conversation id`);
        const next = n < attemptsPlanned ? nextAttemptAt(input.placeHours, input.placeTz, n) : null;
        if (next && tryInTime(next.at, input.reservedAtIso, n, lead)) {
          await record({
            attempts,
            attempts_state: "scheduled",
            next_attempt_at: next.at.toISOString(),
            claimed_at: null,
            last_call_state:
              `intent ${n}: placed without a conversation id — counted as no answer — ${next.reason}`
                .slice(0, 200),
          });
          return;
        }
        const ended: Record<string, unknown> = {
          attempts,
          attempts_state: "exhausted",
          next_attempt_at: null,
          state: "unresolved",
          callback_state: "skipped",
          ...releaseOldHold,
          last_call_state: `intent ${n}: placed without a conversation id — ${
            next ? lateTryNote(next.at, input.reservedAtIso, lead) : "attempts spent"
          }`.slice(0, 200),
        };
        const call = notBookedCall(ended.state, guest(), ended.last_call_state);
        await record(call ? { ...ended, ...call.patch } : ended);
        await notify("unresolved");
        return;
      }

      // Placed. attempts_state stays 'running' and the conversation id is the
      // join key: the outcome arrives by message (webhook-elevenlabs-post-call,
      // or the cron's read, once per sweep) and
      // _shared/reservations/reservation-call-outcome.ts applies it.
      entry.conversation_id = call.conversationId;
      entry.result = "ringing";
      await record({
        attempts,
        last_conversation_id: call.conversationId,
        last_call_state: `intent ${n}: ringing`,
      });
      return;
    }

    await end(
      "no_answer",
      `no answer after ${made} intent${made === 1 ? "" : "s"}`,
    );
  } catch (e) {
    if (e instanceof OrphanedRunError) return; // ticket moved on — stop quietly
    // Guarded by run_id directly: if the run was orphaned between the throw
    // and here, this write must not clobber the ticket's new life.
    await endAtDeadEnd(
      {
        write: async (patch) => {
          const res = await writeReservation(admin, {
            mode: "update",
            id: reservationId,
            patch: patch as ReservationPatch,
            match: { run_id: input.runId },
            select: "id",
          });
          return res.ok && !!res.row;
        },
        notify,
      },
      "crash",
      `failed: ${e instanceof Error ? e.message : "run crashed"}`,
      releaseOldHold,
      guest(),
    );
  }
}

// internal-reservation-call-place · the guest legs, split from call-legs.ts
// (MESITA-7036): the guest call and its retry ladder (legs 2/3) and the
// reminder (leg 7). Every ticket write is guarded by the run's run_id
// (call-leg-io.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { placeOutboundCall } from "../integrations/elevenlabs/elevenlabs.ts";
import { deferToCallableHour, nextGuestCallAt, spentLadderPatch } from "./reservation-callback.ts";
import { REMINDER_MAX_ATTEMPTS, reminderParkPatch } from "./reservation-reminder.ts";
import { classifyPlacementFailure, outageRetryAt } from "./reservation-run.ts";
import { callLengthOverride, legDynamicVariables, type ReservationLegVars } from "./reservation-legs.ts";
import type { ReservationAttempt } from "./reservation-shape.ts";
import { failedEntry, openEntry } from "./call-log.ts";
import { guardedRecord, OrphanedRunError, resolveLines } from "./call-leg-io.ts";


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
    maxDurationSecs: callLengthOverride(input.legVars.maxCallMinutes),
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
      maxDurationSecs: callLengthOverride(input.legVars.maxCallMinutes),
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

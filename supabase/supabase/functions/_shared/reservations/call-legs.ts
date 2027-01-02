// internal-reservation-call-place · the leg runners (moved from the
// function folder, MESITA-5448).
//
// Everything that runs AFTER the HTTP response, inside the background task:
// the booking call (leg 1) and the notice to the place (legs 5/6).
// call-launch.ts validates;
// call-launch-intents.ts claims the ticket (rotating run_id) and hands one of
// these to runInBackground. Every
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
//
// The notice lives in call-leg-notice.ts and the guarded write, meter and
// lines in call-leg-io.ts (MESITA-7036); this file keeps the booking call
// (leg 1).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { placeOutboundCall, resolveElevenLabsKey } from "../integrations/elevenlabs/elevenlabs.ts";
import type { RetryConfig } from "./reservations-config.ts";
import { atOrAfterOpening, lateTryNote, nextAttemptAt, tryInTime } from "./reservation-retry.ts";
import { beforeTable } from "./call-outcome-booking.ts";
import { hadUnreadCall, unreadCallNote } from "./call-result.ts";
import { readReservable } from "./place-reservable.ts";
import { classifyPlacementFailure, outageRetryAt } from "./reservation-run.ts";
import { callLengthOverride, legDynamicVariables, type ReservationLegVars } from "./reservation-legs.ts";
import { writeReservation } from "./reservation-doc.ts";
import { owedNotice, type ReservationAttempt, type ReservationPatch } from "./reservation-shape.ts";
import type { ReservationOutcome } from "./reservation-notification.ts";
import { type DeadEnd, type DeadEndIo, endAtDeadEnd } from "./reservation-dead-end.ts";
import { capInPlace, nextRowNumber, thisRound } from "./call-log.ts";
import { bumpPlaceCalls, guardedRecord, OrphanedRunError, releasePlaceCall, resolveLines } from "./call-leg-io.ts";

/** Closes a booking row that ended where it was placed. */
function closeAtPlacement(entry: ReservationAttempt, outcome: string): void {
  entry.ended_at = new Date().toISOString();
  entry.duration_secs = null;
  entry.outcome = outcome.slice(0, 200);
  entry.summary = null;
}

type BookingInput = {
  admin: SupabaseClient;
  reservationId: string;
  /** How many calls this round gets (callsAllowed). */
  attemptsPlanned: number;
  /** Admin › Settings › Reservations, read at this wake. */
  retry: RetryConfig;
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
  bookerAgentId: string; // a1 (fallback: the original agent)
  legVars: ReservationLegVars;
  runId: string;
  projectId: string;
  outageRetries: number;
  placeCallCap: number;
  /** Old reserved_at when this run MODIFIES a confirmed booking (T3/eng-review). */
  modificationOfIso: string | null;
  /** Writes the guest's Me › Notifications row; never throws. */
  notify: (outcome: ReservationOutcome) => Promise<void>;
};

/** One booking run: its input, its log and its guarded writes. */
type BookingRun = BookingInput & {
  /** Prior runs' entries stay in the log; this run appends to them. */
  attempts: ReservationAttempt[];
  /** How long before the table the calls stop. */
  lead: number;
  releaseOldHold: ReservationPatch;
  /** The ticket write, guarded by run_id. */
  record: (patch: Record<string, unknown>) => Promise<void>;
  /** Ends the ticket and tells the guest. */
  end: (d: DeadEnd, reason: string, extra?: Record<string, unknown>) => Promise<unknown>;
};

/** What a booking call needs to ring. */
type CallingLine = { key: string; placeLineId: string };

function openRun(input: BookingInput): BookingRun {
  const record = async (patch: Record<string, unknown>) => {
    await guardedRecord(input.admin, input.reservationId, input.runId, patch);
  };
  // Failed to book new terms while the place still HOLDS the old slot → the
  // old hold must be released (leg 5 through the reschedule door). The cron
  // sweeps the owed notice within a minute.
  const releaseOldHold = input.modificationOfIso ? owedNotice("place_cancel") : {};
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
    notify: input.notify,
  };
  return {
    ...input,
    attempts: [...input.priorAttempts],
    lead: input.retry.expireBeforeMinutes,
    releaseOldHold,
    record,
    end: (d, reason, extra = {}) => endAtDeadEnd(deadEndIo, d, reason, { ...releaseOldHold, ...extra }),
  };
}

// Leg 1 — fires AFTER the HTTP response: places ONE booking call (the next
// intent) and returns once its conversation id is saved. A placement that
// fails parks the ticket for the cron; the call's outcome is applied by
// _shared/reservations/reservation-call-outcome.ts.
export async function runIntents(input: BookingInput): Promise<void> {
  const run = openRun(input);
  try {
    const line = await readyToRing(run);
    if (!line) return;
    const n = run.attemptsDone + 1;
    if (n <= run.attemptsPlanned && await placeIntent(run, n, line) === "done") return;
    // Tries that rang or were placed, for the end note (MESITA-5640).
    const made = Math.max(run.attemptsDone, Math.min(n, run.attemptsPlanned));
    await run.end("no_answer", `no answer after ${made} intent${made === 1 ? "" : "s"}`);
  } catch (e) {
    if (e instanceof OrphanedRunError) return; // ticket moved on — stop quietly
    await endCrashed(run, e);
  }
}

/** Parks the ticket for the cron to wake at `at`. */
async function park(run: BookingRun, at: Date, line: string, extra: Record<string, unknown> = {}): Promise<void> {
  await run.record({
    ...extra,
    attempts_state: "scheduled",
    next_attempt_at: at.toISOString(),
    last_call_state: line.slice(0, 200),
  });
}

/** The gates before any call. Null = the run is over, already written. */
async function readyToRing(run: BookingRun): Promise<CallingLine | null> {
  // The first call rings now even when the place is closed (MESITA-5009).
  // The only stop here is the table's own time: nothing rings at or after it.
  if (!beforeTable(new Date(), run.reservedAtIso)) {
    await run.end("expired", "the table's time passed — not calling");
    return null;
  }
  const reservable = await readReservable(run.admin, run.projectId);
  if (reservable.error) {
    await park(
      run,
      new Date(Date.now() + 15 * 60_000),
      `could not read the Reservations switch — ${reservable.error}`,
    );
    return null;
  }
  if (!reservable.reservable) {
    await run.end("closed", "Reservations is off — not calling");
    return null;
  }
  const key = await resolveElevenLabsKey();
  if (!key?.startsWith("sk_")) {
    await run.end("no_key", "no ELEVENLABS_KEY");
    return null;
  }
  const lines = await resolveLines(key);
  if (lines.ok) return { key, placeLineId: lines.placeLineId };
  // Our calling line, not the place: ride the outage clock like any
  // platform failure, and end the ticket once it is spent.
  // A retry that would ring past the give-up line is not parked: the
  // ticket ends now, as the outcome path ends it (MESITA-5851).
  const why = `line resolution failed: ${lines.error}`;
  const next = outageRetryAt(run.outageRetries);
  if (!next) {
    await run.end("no_line", `${why} — outage clock spent`);
  } else if (tryInTime(next.at, run.reservedAtIso, run.attemptsDone, run.lead)) {
    await park(run, next.at, `${why} — ${next.reason}`, { outage_retries: run.outageRetries + 1 });
  } else {
    await run.end("expired", `${why} — ${lateTryNote(next.at, run.reservedAtIso, run.lead)}`);
  }
  return null;
}

/** Places booking intent `n`. "spent" = the last try failed to place, so the
 *  caller ends the ticket; "done" = the ticket is already written. */
async function placeIntent(run: BookingRun, n: number, line: CallingLine): Promise<"done" | "spent"> {
  const { admin, attempts, legVars } = run;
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
  await run.record({
    attempts,
    call_attempts: n,
    last_called_at: entry.started_at,
    last_call_state: `intent ${n}: dialing`,
  });

  // Per-place daily meter — booking calls and place notices share it.
  const meter = await bumpPlaceCalls(admin, run.projectId, run.placeTz);
  if (meter !== null && meter > run.placeCallCap) {
    attempts.pop(); // never rang — the entry must not count
    await heldByDailyCap(run, n);
    return "done";
  }

  const call = await placeOutboundCall(line.key, {
    maxDurationSecs: callLengthOverride(legVars.maxCallMinutes),
    agentId: run.bookerAgentId,
    agentPhoneNumberId: line.placeLineId,
    toNumber: run.businessNumber,
    dynamicVariables: legDynamicVariables(
      afterUnread ? { ...legVars, placeNotes: unreadCallNote(legVars) } : legVars,
      { callContext: run.modificationOfIso ? "modification" : "booking" },
    ),
  });
  if (!call.ok) await releasePlaceCall(admin, run.projectId, run.placeTz);

  // OUR outage (quota, 5xx, network) is not the place's silence: the
  // attempt is uncharged and the ticket parks on the outage clock.
  if (!call.ok && classifyPlacementFailure(call.httpStatus) === "platform") {
    attempts.pop(); // never rang — the entry must not count
    await notPlacedByOutage(run, n, call.httpStatus);
    return "done";
  }
  // The row stays from here on: only now may the oldest give way.
  capInPlace(attempts);

  if (!call.ok) return await placementRefused(run, n, entry, call.error);
  if (!call.conversationId) {
    await placedWithoutId(run, n, entry);
    return "done";
  }

  // Placed. attempts_state stays 'running' and the conversation id is the
  // join key: the outcome arrives by message (webhook-elevenlabs-post-call,
  // or the cron's read, once per sweep) and
  // _shared/reservations/reservation-call-outcome.ts applies it.
  entry.conversation_id = call.conversationId;
  entry.result = "ringing";
  await run.record({
    attempts,
    last_conversation_id: call.conversationId,
    last_call_state: `intent ${n}: ringing`,
  });
  return "done";
}

/** The place had its calls for the day: the intent is uncharged and waits. */
async function heldByDailyCap(run: BookingRun, n: number): Promise<void> {
  // Six hours on, or the minutes after the place next opens when it is
  // closed by then.
  const after = run.retry.afterOpeningMinutes;
  const held = atOrAfterOpening(run.placeHours, run.placeTz, new Date(Date.now() + 6 * 3600_000), after);
  const reason = held.open === "closed" ? `next call ${after} min after it opens` : "next call in 6 h";
  const why = `intent ${n}: daily place-call cap (${run.placeCallCap}) reached`;
  const uncharged = { attempts: run.attempts, call_attempts: n - 1 };
  // A held try past the give-up line is not parked (MESITA-5851).
  if (tryInTime(held.at, run.reservedAtIso, n - 1, run.lead)) {
    await park(run, held.at, `${why} — ${reason}`, uncharged);
  } else {
    await run.end("expired", `${why} — ${lateTryNote(held.at, run.reservedAtIso, run.lead)}`, uncharged);
  }
}

/** Our platform could not place the call: the intent is uncharged. */
async function notPlacedByOutage(run: BookingRun, n: number, httpStatus: number | null | undefined): Promise<void> {
  const uncharged = { attempts: run.attempts, call_attempts: n - 1 };
  const why = `intent ${n}: not placed (HTTP ${httpStatus ?? "network"})`;
  const next = outageRetryAt(run.outageRetries);
  if (!next) {
    await run.end("outage", `intent ${n}: platform outage persisted — ended`, uncharged);
  } else if (tryInTime(next.at, run.reservedAtIso, n - 1, run.lead)) {
    await park(run, next.at, `${why} — ${next.reason}`, { ...uncharged, outage_retries: run.outageRetries + 1 });
  } else {
    // A retry past the give-up line is not parked (MESITA-5851).
    await run.end("expired", `${why} — ${lateTryNote(next.at, run.reservedAtIso, run.lead)}`, uncharged);
  }
}

/** The provider refused the call: the intent is charged. */
async function placementRefused(
  run: BookingRun,
  n: number,
  entry: ReservationAttempt,
  error: string,
): Promise<"done" | "spent"> {
  const { attempts } = run;
  const why = `intent ${n} failed: ${error}`;
  entry.result = `placement failed: ${error}`.slice(0, 160);
  closeAtPlacement(entry, why);
  if (n >= run.attemptsPlanned) {
    await run.record({ attempts, last_call_state: why.slice(0, 200) });
    return "spent";
  }
  const next = nextAttemptAt(run.placeHours, run.placeTz, run.retry);
  if (tryInTime(next.at, run.reservedAtIso, n, run.lead)) {
    await park(run, next.at, `${why} — ${next.reason}`, { attempts });
  } else {
    await run.end("expired", `intent ${n} failed and ${lateTryNote(next.at, run.reservedAtIso, run.lead)}`);
  }
  return "done";
}

/** No id = no way to learn how it ended, or whether the place picked
 *  up. It counts as an unanswered attempt (MESITA-5561): the next one
 *  is scheduled while attempts remain and the table's time has not
 *  passed, and opens by asking whether the table is already noted. */
async function placedWithoutId(run: BookingRun, n: number, entry: ReservationAttempt): Promise<void> {
  const { attempts } = run;
  const why = `intent ${n}: placed without a conversation id`;
  entry.result = "unknown";
  closeAtPlacement(entry, why);
  console.error(`[reservation-call] ${run.reservationId} ${why}`);
  const next = n < run.attemptsPlanned ? nextAttemptAt(run.placeHours, run.placeTz, run.retry) : null;
  if (next && tryInTime(next.at, run.reservedAtIso, n, run.lead)) {
    await park(run, next.at, `${why} — counted as no answer — ${next.reason}`, { attempts, claimed_at: null });
    return;
  }
  await run.record({
    attempts,
    attempts_state: "exhausted",
    next_attempt_at: null,
    state: "unresolved",
    end_reason: "unread",
    ...run.releaseOldHold,
    last_call_state: `${why} — ${
      next ? lateTryNote(next.at, run.reservedAtIso, run.lead) : "attempts spent"
    }`.slice(0, 200),
  });
  await run.notify("unresolved");
}

/** Guarded by run_id directly: if the run was orphaned between the throw
 *  and here, this write must not clobber the ticket's new life. */
async function endCrashed(run: BookingRun, e: unknown): Promise<void> {
  await endAtDeadEnd(
    {
      write: async (patch) => {
        const res = await writeReservation(run.admin, {
          mode: "update",
          id: run.reservationId,
          patch: patch as ReservationPatch,
          match: { run_id: run.runId },
          select: "id",
        });
        return res.ok && !!res.row;
      },
      notify: run.notify,
    },
    "crash",
    `failed: ${e instanceof Error ? e.message : "run crashed"}`,
    run.releaseOldHold,
  );
}

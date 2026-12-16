// internal-reservation-call-place · the leg runners (moved from the
// function folder, MESITA-5448).
//
// Everything that runs AFTER the HTTP response, inside the background task:
// the booking call (leg 1), the guest call (legs 2/3), the cancellation
// notice (legs 5/6) and the reminder (leg 7). call-launch.ts validates;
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
// The guest legs live in call-leg-guest.ts, the cancellation notice in
// call-leg-notice.ts and the guarded write, meter and lines in
// call-leg-io.ts (MESITA-7036); this file keeps the booking call (leg 1).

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
import {
  type DeadEnd,
  type DeadEndIo,
  endAtDeadEnd,
  notBookedCall,
  type NotBookedGuest,
} from "./reservation-dead-end.ts";
import { capInPlace, nextRowNumber, thisRound } from "./call-log.ts";
import { bumpPlaceCalls, guardedRecord, OrphanedRunError, releasePlaceCall, resolveLines } from "./call-leg-io.ts";

/** Closes a booking row that ended where it was placed. */
function closeAtPlacement(entry: ReservationAttempt, outcome: string): void {
  entry.ended_at = new Date().toISOString();
  entry.duration_secs = null;
  entry.outcome = outcome.slice(0, 200);
  entry.summary = null;
}

// Leg 1 — fires AFTER the HTTP response: places ONE booking call (the next
// intent) and returns once its conversation id is saved. A placement that
// fails parks the ticket for the cron; the call's outcome (and the guest call
// that follows a yes or a counter-offer) is applied by
// _shared/reservations/reservation-call-outcome.ts.
export async function runIntents(input: {
  admin: SupabaseClient;
  reservationId: string;
  /** How many calls this round gets (callsAllowed). */
  attemptsPlanned: number;
  /** Admin › Configurations › Reservations, read at this wake. */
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
  const lead = input.retry.expireBeforeMinutes;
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
        // Six hours on, or the minutes after the place next opens when it is
        // closed by then.
        const after = input.retry.afterOpeningMinutes;
        const held = atOrAfterOpening(input.placeHours, input.placeTz, new Date(Date.now() + 6 * 3600_000), after);
        const paced = {
          at: held.at,
          reason: held.open === "closed" ? `next call ${after} min after it opens` : "next call in 6 h",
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
        maxDurationSecs: callLengthOverride(legVars.maxCallMinutes),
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
          const next = nextAttemptAt(input.placeHours, input.placeTz, input.retry);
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
        const next = n < attemptsPlanned ? nextAttemptAt(input.placeHours, input.placeTz, input.retry) : null;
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
          end_reason: "unread",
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

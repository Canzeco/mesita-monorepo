// The booking leg's decision (MESITA-3618): what one finished a1 call to the
// place earns — a1's reported verdict, a platform kill, no answer, an unread
// end — and whether a retry is still worth placing. decideLegOutcome
// (reservation-call-outcome.ts) calls it for the book leg.

import { type RetryConfig, RETRY_SEED } from "./reservations-config.ts";
import { lateTryNote, nextAttemptAt, tryInTime } from "./reservation-retry.ts";
import { placeZone } from "../core/local-time.ts";
import { deferToCallableHour } from "./reservation-callback.ts";
import { reminderParkPatch } from "./reservation-reminder.ts";
import { outageRetryAt } from "./reservation-run.ts";
import type { ReservationAttempt, ReservationPatch } from "./reservation-shape.ts";
import { owedNotice } from "./reservation-shape.ts";
import type { ReservationOutcome } from "./reservation-notification.ts";
import { NO_FACTS, withEntry } from "./call-log.ts";
import { deadEndOutcome, deadEndPatch } from "./reservation-dead-end.ts";
import type { CallResult } from "./call-result.ts";
import type { OutcomePlace, OutcomeTicket } from "./call-outcome-legs.ts";

export type LegDecision = {
  patch: ReservationPatch;
  /** A Me › Notifications row the guest must get. */
  notify?: ReservationOutcome;
  /** The guest call is parked due now — kick the engine (callback_retry). */
  kickCallback?: boolean;
};

const REPORTABLE = [
  "confirmed",
  "declined",
  "counter_offer",
  "unreachable",
  "wrong_number",
  "machine",
];
export const num = (v: number | null | undefined) => (typeof v === "number" ? v : 0);
export const cut = (s: string) => s.slice(0, 200);

/** Minutes the guest has to pick one of the place's times in the app before
 *  a2 phones them once (MESITA-3958). */
const COUNTER_OFFER_CALL_DELAY_MIN = 15;

export function decideBooking(
  t: OutcomeTicket,
  r: CallResult,
  place: OutcomePlace | null,
  platformKill: boolean,
  now: Date,
  retry: RetryConfig,
): LegDecision {
  const { expireBeforeMinutes } = retry;
  const zone = placeZone(place);
  const n = num(t.call_attempts);
  // How many calls this round gets, as the launch stamped it (callsAllowed).
  const planned = num(t.attempts_planned) || RETRY_SEED.maxAttempts;
  // The next try, when one is left AND it can still ring: before the table's
  // time (MESITA-3958) and, from the third call on, before the line where the sweep
  // stops trying (MESITA-5640). Otherwise the ticket ends with this call, so
  // the guest is told now and no try is parked that would never ring.
  const planNext = n < planned
    ? nextAttemptAt(place?.hours ?? null, zone, retry, now)
    : null;
  const next =
    planNext && tryInTime(planNext.at, t.reserved_at, n, expireBeforeMinutes)
      ? planNext
      : null;
  const spent = planNext
    ? lateTryNote(planNext.at, t.reserved_at, expireBeforeMinutes)
    : "attempts spent";
  const prior: ReservationAttempt[] = Array.isArray(t.attempts)
    ? (t.attempts as ReservationAttempt[]).map((a) => ({ ...a }))
    : [];
  // A call with no row gets one here, so the result this decision sets is the
  // one its row closes with: "unknown" would make the next call open with the
  // "already noted?" question although this call was read (MESITA-5654).
  const attempts =
    typeof t.last_conversation_id === "string" && t.last_conversation_id !== ""
      ? withEntry(prior, t.last_conversation_id, r.facts ?? NO_FACTS, now)
      : prior;
  const entry =
    [...attempts].reverse().find((a) =>
      a.conversation_id === t.last_conversation_id
    ) ??
      null;
  const setResult = (result: string) => {
    if (entry) entry.result = result;
  };
  // Failed to book new terms while the place still HOLDS the old slot → the
  // old hold must be released (leg 5); the cron sweeps the owed notice.
  const releaseOldHold: ReservationPatch = t.modification_of
    ? owedNotice("place_cancel")
    : {};
  const verdictReported =
    t.reported_verdict && REPORTABLE.includes(t.reported_verdict)
      ? t.reported_verdict
      : null;
  // a1's own "a menu or a recording answered and no person came on"
  // (MESITA-5859) is not a verdict from a person: it is the machine pickup of
  // MESITA-5622, which ElevenLabs cannot see when the menu talks.
  const machineReported = verdictReported === "machine";
  const reported = machineReported ? null : verdictReported;

  if (!reported && !machineReported && platformKill) {
    // The platform killed a placed call: park on the outage clock, attempt
    // NOT charged. Its row stays in the log (MESITA-5562): the call was
    // placed. The retry dials under the same intent number and takes the
    // next row number (MESITA-5654).
    setResult("platform_killed");
    const next = outageRetryAt(num(t.outage_retries), now);
    // A retry that would ring past the give-up line is not parked: the
    // ticket ends now, as the sweep would end it at its next minute
    // (MESITA-5851). The killed call was not charged, so n - 1 tries rang.
    if (
      next && !tryInTime(next.at, t.reserved_at, n - 1, expireBeforeMinutes)
    ) {
      return {
        patch: deadEndPatch(
          "expired",
          `intent ${n}: platform killed the call (code ${r.errorCode}) — ${
            lateTryNote(next.at, t.reserved_at, expireBeforeMinutes)
          }`,
          { attempts, call_attempts: n - 1, ...releaseOldHold },
        ) as ReservationPatch,
        notify: deadEndOutcome("expired"),
      };
    }
    return {
      patch: next
        ? {
          attempts,
          call_attempts: n - 1,
          outage_retries: num(t.outage_retries) + 1,
          attempts_state: "scheduled",
          next_attempt_at: next.at.toISOString(),
          last_call_state: cut(
            `intent ${n}: platform killed the call (code ${r.errorCode}) — ${next.reason}`,
          ),
        }
        : {
          attempts,
          call_attempts: n - 1,
          attempts_state: "exhausted",
          next_attempt_at: null,
          state: "unresolved",
          end_reason: "our_side",
          callback_state: "skipped",
          ...releaseOldHold,
          last_call_state: cut(
            `intent ${n}: platform outage persisted — ended`,
          ),
        },
      // Only an end tells the guest: a parked retry is still Pending.
      ...(next ? {} : { notify: "unresolved" as const }),
    };
  }

  // A pickup where the callee has no turn with text is nobody (MESITA-5622):
  // with no verdict from a1 the call is no answer, not "answered, no verdict",
  // so the next call does not open by asking whether the table is already
  // noted. A voicemail flag over a callee who spoke is not this case: it falls
  // to "answered, no verdict" below and keeps the question (MESITA-5858). a1
  // reporting `machine` is the same pickup, whatever the platform read
  // (MESITA-5859). That report decides even when r.final is false, on
  // purpose: a1 said it mid-call, so the cron's give-up on a result it never
  // read (GIVE_UP) still ends the try as no answer, not as "outcome unknown"
  // with its "already noted?" opening, as any other verdict a1 reported
  // outranks an unread end.
  const machine = machineReported || (r.answered && r.machine === true);
  if (
    !reported && (machineReported || (r.final && (!r.answered || machine)))
  ) {
    const noAnswer = machine
      ? `no answer (${
        r.voicemail
          ? "voicemail"
          : machineReported
          ? "phone menu or recording"
          : "nobody spoke"
      })`
      : "no answer";
    setResult("no_answer");
    if (next) {
      // The place's own hours decide when we try again; the cron wakes it.
      return {
        patch: {
          attempts,
          attempts_state: "scheduled",
          next_attempt_at: next.at.toISOString(),
          // The call is over: the next attempt starts from a blank verdict.
          ...(machineReported ? { reported_verdict: null } : {}),
          last_call_state: cut(`intent ${n}: ${noAnswer} — ${next.reason}`),
        },
      };
    }
    return {
      patch: {
        attempts,
        attempts_state: "exhausted",
        next_attempt_at: null,
        state: "unreachable",
        end_reason: machine ? "nobody_books" : "no_answer",
        callback_state: "skipped",
        ...releaseOldHold,
        // The calls made, not the configured maximum (MESITA-5640).
        last_call_state: cut(
          `no answer after ${n} intent${n === 1 ? "" : "s"}${
            planNext ? ` — ${spent}` : ""
          }`,
        ),
      },
      notify: "unreachable",
    };
  }

  // A placed call Mesita could not read counts as an unanswered attempt
  // (MESITA-5561): the next attempt is scheduled while attempts remain and
  // the table's time has not passed. The claim is not touched here:
  // decideLegOutcome releases it only when no other leg of the ticket is in
  // flight (MESITA-5922), so a running notice keeps its clock. That call
  // opens by asking whether the table is already noted (unreadCallNote), so
  // a place that may have said yes is not asked blindly for a second one.
  // Null = no retry is left: the caller ends the ticket.
  const retryUnread = (result: string, why: string): LegDecision | null => {
    setResult(result);
    if (!next) return null;
    return {
      patch: {
        attempts,
        attempts_state: "scheduled",
        next_attempt_at: next.at.toISOString(),
        // The call is over: the next attempt starts from a blank verdict.
        reported_verdict: null,
        last_call_state: cut(
          `intent ${n}: ${why} — counted as no answer — ${next.reason}`,
        ),
      },
    };
  };
  if (!reported && !r.final) {
    // Never learned the end of the call.
    const why = `outcome unknown (${r.unread ?? `status ${r.status}`})`;
    return retryUnread("unknown", why) ?? {
      patch: {
        attempts,
        attempts_state: "exhausted",
        next_attempt_at: null,
        state: "unresolved",
        end_reason: "unread",
        callback_state: "skipped",
        ...releaseOldHold,
        last_call_state: cut(`intent ${n}: ${why} — ${spent}`),
      },
      notify: "unresolved",
    };
  }

  // Answered. Only a1's spoken, reported answer decides (MESITA-3958, Pato:
  // "should the agent really call back the human???"): the platform's
  // call_successful guess never confirms or declines a table.
  const verdict = reported ?? "unknown";

  if (verdict === "wrong_number") {
    setResult("wrong_number");
    return {
      patch: {
        attempts,
        attempts_state: "exhausted",
        next_attempt_at: null,
        state: "unresolved",
        end_reason: "wrong_number",
        callback_state: "skipped",
        // A move that reached a wrong line still owes the old table's release
        // (MESITA-5924), like every other failed end of a change.
        ...releaseOldHold,
        last_call_state: cut(
          `intent ${n}: wrong number — the line isn't the place${
            t.outcome_note ? ` (${t.outcome_note})` : ""
          }`,
        ),
      },
      notify: "unresolved",
    };
  }
  if (verdict === "unreachable") {
    setResult("unreachable");
    if (next) {
      return {
        patch: {
          attempts,
          attempts_state: "scheduled",
          next_attempt_at: next.at.toISOString(),
          // The call is over: the next attempt starts from a blank verdict.
          reported_verdict: null,
          last_call_state: cut(
            `intent ${n}: no one who books was reached — ${next.reason}`,
          ),
        },
      };
    }
    return {
      patch: {
        attempts,
        attempts_state: "exhausted",
        next_attempt_at: null,
        state: "unreachable",
        end_reason: "nobody_books",
        callback_state: "skipped",
        ...releaseOldHold,
        last_call_state: cut(
          `intent ${n}: no one who books was reached — ${
            planNext ? spent : "giving up"
          }`,
        ),
      },
      notify: "unreachable",
    };
  }

  const appOnly = t.consumer_notify === "app";
  const nowIso = now.toISOString();
  if (verdict === "confirmed") {
    // The app always tells the guest. A call comes only when they asked for
    // one on Reserve (MESITA-4187, "On confirmation: app + call me"); the
    // default stays MESITA-3961's: no call for a table that needs no answer.
    // The call is a2's confirmation leg: due now, kicked at once; the guest's
    // acknowledgement (consumer_confirmed_at) waits for that call.
    const callOnConfirm = t.confirm_notify === "call";
    setResult("confirmed");
    // MESITA-3957: a time a1 took inside the guest's window becomes the table.
    const tableAt = t.reported_time ?? t.reserved_at;
    // The guest's phone rings only in callable hours (09:00-22:00 their
    // time); a confirmation reached at night waits for the morning.
    const confirmCall = callOnConfirm ? deferToCallableHour(now, zone) : null;
    return {
      patch: {
        ...(t.reported_time
          ? { reserved_at: t.reported_time, reported_time: null }
          : {}),
        attempts,
        attempts_state: "answered",
        next_attempt_at: null,
        state: "confirmed",
        confirmed_at: nowIso,
        callback_at: nowIso,
        callback_next_attempt_at: confirmCall ? confirmCall.at.toISOString() : null,
        callback_state: callOnConfirm ? "scheduled" : "skipped",
        // App only: the in-app state IS the guest's acknowledgement.
        ...(callOnConfirm ? {} : { consumer_confirmed_at: nowIso }),
        outage_retries: 0,
        // A confirmed MODIFICATION moved the booking on this very call.
        modification_of: null,
        ...reminderParkPatch(
          zone,
          tableAt ? new Date(tableAt) : null,
          appOnly ? "app" : "call",
          now,
        ),
        last_call_state: callOnConfirm
          ? `intent ${n}: place confirmed — the app tells the guest; a2 calls (guest asked)`
          : `intent ${n}: place confirmed — the app tells the guest; no call`,
      },
      notify: "confirmed",
      // Deferred to the morning: the minute cron rings it when it is due.
      kickCallback: !!confirmCall && !confirmCall.deferred,
    };
  }
  if (verdict === "counter_offer") {
    // The ticket STAYS pending; the guest hears the options and their pick
    // (agent-confirmer-reservation-confirm) re-fires the engine.
    setResult("counter_offer");
    return {
      patch: {
        attempts,
        attempts_state: "answered",
        next_attempt_at: null,
        callback_at: nowIso,
        // The guest picks in the app first; a2 phones only if nothing came
        // in COUNTER_OFFER_CALL_DELAY_MIN (MESITA-3958). A pick in the app
        // clears this (reservation-confirm.ts), so no call goes out.
        callback_next_attempt_at: appOnly ? null : deferToCallableHour(
          new Date(now.getTime() + COUNTER_OFFER_CALL_DELAY_MIN * 60_000),
          zone,
        ).at.toISOString(),
        callback_state: appOnly ? "skipped" : "scheduled",
        last_call_state: appOnly
          ? `intent ${n}: place counter-offer — guest prefers app-only; no call`
          : `intent ${n}: place counter-offer — the guest picks in the app; a2 calls in ${COUNTER_OFFER_CALL_DELAY_MIN} min if not`,
      },
      notify: "counter_offer",
      // No kick: the minute cron rings a2 when the wait runs out.
      kickCallback: false,
    };
  }
  if (verdict === "declined") {
    setResult("declined");
    return {
      patch: {
        attempts,
        attempts_state: "answered",
        next_attempt_at: null,
        state: "declined",
        callback_state: "skipped",
        // A1's brief asks the place to drop the old booking too: no notice.
        modification_of: null,
        last_call_state: `intent ${n}: place declined — no guest call`,
      },
      notify: "declined",
    };
  }
  // Answered, and a1 never reported a verdict.
  const silent =
    `answered, a1 reported no verdict (status ${r.status}, call_successful ${
      r.callSuccessful ?? "none"
    })`;
  const unread = retryUnread("no_verdict", silent);
  if (unread) return unread;
  // The spent end: the ticket ends unresolved, and so does this call's row.
  // retryUnread wrote no_verdict on it; that result only matters to a next
  // call's "already noted?" opening, and there is no next call.
  setResult("unresolved");
  return {
    patch: {
      attempts,
      // The ticket's fields end like the spent unknown end above (exhausted,
      // no next try); only the row's result differs (unresolved, not
      // unknown).
      attempts_state: "exhausted",
      next_attempt_at: null,
      state: "unresolved",
      end_reason: "unread",
      callback_state: "skipped",
      // The change was not made and the place still holds the old table.
      ...releaseOldHold,
      last_call_state: cut(`intent ${n}: ${silent} — ${spent}`),
    },
    notify: "unresolved",
  };
}

/** A retry is worth placing only before the table's time. */
export function beforeTable(
  at: Date,
  reservedAt: string | null | undefined,
): boolean {
  if (!reservedAt) return true;
  const table = new Date(reservedAt).getTime();
  return Number.isNaN(table) || at.getTime() < table;
}

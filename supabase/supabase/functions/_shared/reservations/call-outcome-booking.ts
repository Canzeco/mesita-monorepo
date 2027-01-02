// The booking leg's decision (MESITA-3618): what one finished a1 call to the
// place earns — a1's reported verdict, a platform kill, no answer, an unread
// end — and whether a retry is still worth placing. decideLegOutcome
// (call-outcome-decide.ts) calls it for the book leg.

import { RETRY_SEED, type RetryConfig } from "./reservations-config.ts";
import { lateTryNote, nextAttemptAt, tryInTime } from "./reservation-retry.ts";
import { placeZone } from "../core/local-time.ts";
import { outageRetryAt } from "./reservation-run.ts";
import type {
  ReservationAttempt,
  ReservationPatch,
} from "./reservation-shape.ts";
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
};

const REPORTABLE = [
  "confirmed",
  "declined",
  "counter_offer",
  "unreachable",
  "wrong_number",
  "machine",
];
export const num = (
  v: number | null | undefined,
) => (typeof v === "number" ? v : 0);
export const cut = (s: string) => s.slice(0, 200);

/** One finished booking call, read once: every step below decides from this. */
type BookingRead = ReturnType<typeof readBooking>;

function readBooking(
  t: OutcomeTicket,
  r: CallResult,
  place: OutcomePlace | null,
  now: Date,
  retry: RetryConfig,
) {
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
  return {
    t,
    r,
    now,
    expireBeforeMinutes,
    n,
    planNext,
    next,
    spent,
    attempts,
    setResult,
    releaseOldHold,
    machineReported,
    reported,
  };
}

/** What one finished booking call earns. The first step that applies decides,
 *  so the order is the rule: a verdict a1 reported outranks a platform kill, a
 *  silent pickup and an unread end. */
export function decideBooking(
  t: OutcomeTicket,
  r: CallResult,
  place: OutcomePlace | null,
  platformKill: boolean,
  now: Date,
  retry: RetryConfig,
): LegDecision {
  const b = readBooking(t, r, place, now, retry);
  if (!b.reported) {
    if (platformKill && !b.machineReported) return platformKilled(b);
    const machine = b.machineReported || (r.answered && r.machine === true);
    if (b.machineReported || (r.final && (!r.answered || machine))) {
      return nobodyAnswered(b, machine);
    }
    if (!r.final) return endUnread(b);
  }
  // Answered. Only a1's spoken, reported answer decides (MESITA-3958, Pato:
  // "should the agent really call back the human???"): the platform's
  // call_successful guess never confirms or declines a table.
  switch (b.reported) {
    case "wrong_number":
      return wrongNumber(b);
    case "unreachable":
      return nobodyBooks(b);
    case "confirmed":
      return confirmed(b);
    case "counter_offer":
      return counterOffer(b);
    case "declined":
      return declined(b);
    default:
      return noVerdict(b);
  }
}

function platformKilled(b: BookingRead): LegDecision {
  const {
    t,
    r,
    now,
    n,
    attempts,
    expireBeforeMinutes,
    setResult,
    releaseOldHold,
  } = b;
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
        ...releaseOldHold,
        last_call_state: cut(
          `intent ${n}: platform outage persisted — ended`,
        ),
      },
    // Only an end tells the guest: a parked retry is still Pending.
    ...(next ? {} : { notify: "unresolved" as const }),
  };
}

/** A pickup where the callee has no turn with text is nobody (MESITA-5622):
 *  with no verdict from a1 the call is no answer, not "answered, no verdict",
 *  so the next call does not open by asking whether the table is already
 *  noted. A voicemail flag over a callee who spoke is not this case: it falls
 *  to "answered, no verdict" below and keeps the question (MESITA-5858). a1
 *  reporting `machine` is the same pickup, whatever the platform read
 *  (MESITA-5859). That report decides even when r.final is false, on
 *  purpose: a1 said it mid-call, so the cron's give-up on a result it never
 *  read (GIVE_UP) still ends the try as no answer, not as "outcome unknown"
 *  with its "already noted?" opening, as any other verdict a1 reported
 *  outranks an unread end. */
function nobodyAnswered(b: BookingRead, machine: boolean): LegDecision {
  const {
    r,
    n,
    next,
    planNext,
    spent,
    attempts,
    machineReported,
    setResult,
    releaseOldHold,
  } = b;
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

/** A placed call Mesita could not read counts as an unanswered attempt
 *  (MESITA-5561): the next attempt is scheduled while attempts remain and
 *  the table's time has not passed. The claim is not touched here:
 *  decideLegOutcome releases it only when no other leg of the ticket is in
 *  flight (MESITA-5922), so a running notice keeps its clock. That call
 *  opens by asking whether the table is already noted (unreadCallNote), so
 *  a place that may have said yes is not asked blindly for a second one.
 *  Null = no retry is left: the caller ends the ticket. */
function retryUnread(
  b: BookingRead,
  result: string,
  why: string,
): LegDecision | null {
  const { n, next, attempts, setResult } = b;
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
}

function endUnread(b: BookingRead): LegDecision {
  const { r, n, spent, attempts, releaseOldHold } = b;
  // Never learned the end of the call.
  const why = `outcome unknown (${r.unread ?? `status ${r.status}`})`;
  return retryUnread(b, "unknown", why) ?? {
    patch: {
      attempts,
      attempts_state: "exhausted",
      next_attempt_at: null,
      state: "unresolved",
      end_reason: "unread",
      ...releaseOldHold,
      last_call_state: cut(`intent ${n}: ${why} — ${spent}`),
    },
    notify: "unresolved",
  };
}

function wrongNumber(b: BookingRead): LegDecision {
  const { t, n, attempts, setResult, releaseOldHold } = b;
  setResult("wrong_number");
  return {
    patch: {
      attempts,
      attempts_state: "exhausted",
      next_attempt_at: null,
      state: "unresolved",
      end_reason: "wrong_number",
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

/** The call was answered, but never by someone who books. */
function nobodyBooks(b: BookingRead): LegDecision {
  const { n, next, planNext, spent, attempts, setResult, releaseOldHold } = b;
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

function confirmed(b: BookingRead): LegDecision {
  const { t, n, attempts, setResult } = b;
  const nowIso = b.now.toISOString();
  // The app tells the guest (MESITA-3961, MESITA-7295: no guest call): the
  // in-app state IS the guest's acknowledgement.
  setResult("confirmed");
  return {
    patch: {
      // MESITA-3957: a time a1 took inside the guest's window becomes the table.
      ...(t.reported_time
        ? { reserved_at: t.reported_time, reported_time: null }
        : {}),
      attempts,
      attempts_state: "answered",
      next_attempt_at: null,
      state: "confirmed",
      confirmed_at: nowIso,
      consumer_confirmed_at: nowIso,
      outage_retries: 0,
      // A confirmed MODIFICATION moved the booking on this very call.
      modification_of: null,
      last_call_state: `intent ${n}: place confirmed — the app tells the guest`,
    },
    notify: "confirmed",
  };
}

function counterOffer(b: BookingRead): LegDecision {
  const { n, attempts, setResult } = b;
  // The ticket STAYS pending; the guest picks one of the place's times in
  // the app (consumer-reservation-confirm), which re-fires the engine.
  setResult("counter_offer");
  return {
    patch: {
      attempts,
      attempts_state: "answered",
      next_attempt_at: null,
      last_call_state:
        `intent ${n}: place counter-offer — the guest picks in the app`,
    },
    notify: "counter_offer",
  };
}

function declined(b: BookingRead): LegDecision {
  const { n, attempts, setResult } = b;
  setResult("declined");
  return {
    patch: {
      attempts,
      attempts_state: "answered",
      next_attempt_at: null,
      state: "declined",
      // A1's brief asks the place to drop the old booking too: no notice.
      modification_of: null,
      last_call_state: `intent ${n}: place declined`,
    },
    notify: "declined",
  };
}

/** Answered, and a1 never reported a verdict. */
function noVerdict(b: BookingRead): LegDecision {
  const { r, n, spent, attempts, setResult, releaseOldHold } = b;
  const silent =
    `answered, a1 reported no verdict (status ${r.status}, call_successful ${
      r.callSuccessful ?? "none"
    })`;
  const unread = retryUnread(b, "no_verdict", silent);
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

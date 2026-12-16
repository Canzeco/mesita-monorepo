// The per-leg decision of how a placed reservation call ENDS (MESITA-3618):
// the patch one finished call earns, pure. Moved out of
// reservation-call-outcome.ts as it was (MESITA-7205); that file keeps the
// door (applyCallResult, the store) and re-exports what callers read here.

import { type RetryConfig, RETRY_SEED } from "./reservations-config.ts";
import { placeZone } from "../core/local-time.ts";
import { nextGuestCallAt, spentLadderPatch } from "./reservation-callback.ts";
import {
  REMINDER_CLEAR,
  REMINDER_MAX_ATTEMPTS,
} from "./reservation-reminder.ts";
import {
  classifyFailedConversation,
  noticeNextAt,
  outageRetryAt,
} from "./reservation-run.ts";
import { owedNotice } from "./reservation-shape.ts";
import { asLog, closeEntry, LOG_FIELD } from "./call-log.ts";
import { NOT_BOOKED_STATES, notBookedCall } from "./reservation-dead-end.ts";
import type { CallResult } from "./call-result.ts";
import {
  AWAITING,
  claimHeld,
  type Leg,
  type OutcomePlace,
  type OutcomeTicket,
} from "./call-outcome-legs.ts";
import {
  cut,
  decideBooking,
  type LegDecision,
  num,
} from "./call-outcome-booking.ts";

// ── The decision (pure) ────────────────────────────────────────────────────

/** The patch one finished call earns — the rules the poller applied — with
 *  the call's row in its leg's log closed (MESITA-5562) and the ticket's
 *  claim released (MESITA-5564). */
export function decideLegOutcome(
  leg: Leg,
  t: OutcomeTicket,
  r: CallResult,
  place: OutcomePlace | null,
  now: Date = new Date(),
  /** The retry numbers, for a booking call's next try. */
  retry: RetryConfig = RETRY_SEED,
): LegDecision {
  const decided = decideLeg(leg, t, r, place, now, retry);
  const row = t as unknown as Record<string, unknown>;
  // The call is over. The claim goes with it unless another leg of the same
  // ticket is still dialing or on the line: that call's clock is the claim.
  const d: LegDecision = claimHeld({ ...row, ...decided.patch })
    ? decided
    : { ...decided, patch: { ...decided.patch, claimed_at: null } };
  const conv = row[AWAITING[leg].conv];
  if (typeof conv !== "string" || conv === "") return d;
  const field = LOG_FIELD[leg];
  const patch = d.patch as Record<string, unknown>;
  // The booking decision already carries its log, each row's result set.
  const log = asLog(
    leg === "book" && Array.isArray(patch.attempts)
      ? patch.attempts
      : row[field],
  );
  return {
    ...d,
    patch: {
      ...d.patch,
      [field]: closeEntry(log, conv, {
        result: leg === "book" ? undefined : guestCallResult(r, leg),
        outcome: typeof patch.last_call_state === "string"
          ? patch.last_call_state
          : null,
        facts: r.facts,
        now,
      }),
    },
  };
}

/** A guest call's, notice's or reminder's result code. A notice nobody
 *  heard (decideLeg's notice rule) closes its row as no answer. */
function guestCallResult(r: CallResult, leg: Leg): string {
  if (r.answered) {
    if (r.voicemail) return "voicemail";
    if (
      leg === "notice" && (r.machineReported === true || r.machine === true)
    ) {
      return "no_answer";
    }
    return "answered";
  }
  if (
    r.final && r.status === "failed" &&
    classifyFailedConversation(r.errorCode) === "platform"
  ) {
    return "platform_killed";
  }
  return r.final ? "no_answer" : "unknown";
}

function decideLeg(
  leg: Leg,
  t: OutcomeTicket,
  r: CallResult,
  place: OutcomePlace | null,
  now: Date,
  retry: RetryConfig,
): LegDecision {
  const zone = placeZone(place);
  const reservedAt = t.reserved_at ? new Date(t.reserved_at) : null;
  const platformKill = r.final && !r.answered && r.status === "failed" &&
    classifyFailedConversation(r.errorCode) === "platform";
  const outageRetries = num(t.outage_retries);

  if (leg === "book") {
    return withNotBookedCall(
      decideBooking(t, r, place, platformKill, now, retry),
      t,
      zone,
      reservedAt,
      now,
    );
  }

  if (leg === "callback") {
    const label = t.state === "confirmed"
      ? "confirmed"
      : NOT_BOOKED_STATES.includes(t.state)
      ? "not booked"
      : "counter-offer";
    const n = num(t.callback_attempts) + 1;
    // A voicemail or a menu that picked up did not reach the guest: it goes
    // down the no-answer ladder below, not to "guest notified".
    if (r.answered && !r.voicemail && r.machineReported !== true && r.machine !== true) {
      return {
        patch: {
          callback_attempts: n,
          callback_state: "answered",
          callback_next_attempt_at: null,
          outage_retries: 0,
          last_call_state: `${label} — guest notified`,
        },
      };
    }
    if (platformKill) {
      const next = outageRetryAt(outageRetries, now);
      return {
        patch: next
          ? {
            outage_retries: outageRetries + 1,
            callback_state: "scheduled",
            callback_next_attempt_at: next.at.toISOString(),
            last_call_state: cut(
              `${label} — platform killed the call (code ${r.errorCode}) — ${next.reason}`,
            ),
          }
          : {
            callback_state: "failed",
            callback_next_attempt_at: null,
            last_call_state: cut(
              `${label} — platform killed the call — platform outage persisted; needs attention`,
            ),
          },
      };
    }
    const failNote = r.final
      ? "guest didn't answer"
      : "guest call outcome unknown";
    const next = nextGuestCallAt(n, zone, reservedAt, now);
    return {
      patch: next
        ? {
          callback_attempts: n,
          callback_state: "scheduled",
          callback_next_attempt_at: next.at.toISOString(),
          last_call_state: cut(`${label} — ${failNote} — ${next.reason}`),
        }
        : spentLadderPatch(n, label, failNote),
    };
  }

  if (leg === "reminder") {
    if (r.answered) {
      return {
        patch: {
          reminder_attempts: REMINDER_MAX_ATTEMPTS,
          reminder_state: "answered",
          reminder_at: null,
          outage_retries: 0,
          last_call_state: "reminder — guest reached",
        },
      };
    }
    if (platformKill) {
      const next = outageRetryAt(outageRetries, now);
      return {
        patch: next
          ? {
            outage_retries: outageRetries + 1,
            reminder_state: "scheduled",
            reminder_at: next.at.toISOString(),
            last_call_state: cut(
              `reminder — platform killed the call (code ${r.errorCode}) — ${next.reason}`,
            ),
          }
          : {
            reminder_state: "failed",
            reminder_at: null,
            last_call_state:
              "reminder — platform outage persisted; needs attention",
          },
      };
    }
    // Cap 1: voicemail / no-answer is NOT retried. The app is the fallback.
    return {
      patch: {
        reminder_attempts: REMINDER_MAX_ATTEMPTS,
        reminder_state: "skipped",
        reminder_at: null,
        last_call_state: "reminder — guest didn't answer; app is the fallback",
      },
    };
  }

  // leg === "notice"
  const kind = t.notice_kind === "guest_cancel"
    ? "guest_cancel"
    : "place_cancel";
  const isPlaceSide = kind === "place_cancel";
  const who = isPlaceSide ? "place" : "guest";
  const label = t.notice_kind === "offer_taken"
    ? "offer-taken notice (place)"
    : `cancel notice (${who})`;
  const n = num(t.notice_attempts) + 1;
  // A cancel that landed while a notice about the live table was dialing
  // (MESITA-5925): the cancel could not re-arm a notice on the line
  // (MESITA-5919), and what this call said ("the original table stands",
  // "the guest took 8:00") is now wrong. Whatever this call earned, the side
  // that did not cancel is owed the cancel — the place when the guest walked
  // away, the guest when the place called it off — as a fresh notice the
  // retry cron rings.
  const owed = cancelOwedAfter(t);
  if (owed) {
    const heard = r.answered && !r.voicemail && r.machineReported !== true &&
      r.machine !== true;
    return {
      patch: {
        ...owedNotice(owed),
        // A pick's notice nobody heard (MESITA-5945): the place still holds
        // every time it offered, the one the guest took included, so the
        // owed call frees them all (offer_release, call-launch-intents.ts) rather
        // than cancelling only the taken time.
        ...(t.notice_kind === "offer_taken" && !heard && owed === "place_cancel"
          ? { reported_verdict: "counter_offer" as const }
          : {}),
        last_call_state: cut(
          `${label} ${
            heard ? "delivered" : "not delivered"
          } — the table was cancelled during the call; ${
            owed === "place_cancel" ? "the place" : "the guest"
          } is owed the cancel notice`,
        ),
      },
    };
  }
  // A pick's notice (MESITA-5918): the place says the time the guest took is
  // no longer free. The guest holds no table: the ticket ends unresolved, the
  // app tells them, and a2 calls when they asked for a call. a1 said so only
  // to a person, so a voicemail or a menu never reaches this.
  if (
    t.notice_kind === "offer_taken" && t.state === "confirmed" &&
    r.answered && r.goneReported === true && !r.voicemail &&
    r.machineReported !== true
  ) {
    return withNotBookedCall(
      {
        patch: {
          notice_attempts: n,
          notice_state: "done",
          notice_next_at: null,
          outage_retries: 0,
          state: "unresolved",
          end_reason: "offer_gone",
          callback_state: "skipped",
          callback_next_attempt_at: null,
          ...REMINDER_CLEAR,
          last_call_state:
            `${label} — the place no longer has the time the guest took — ended`,
        },
        notify: "unresolved",
      },
      t,
      zone,
      reservedAt,
      now,
    );
  }
  const park = (failNote: string): LegDecision => {
    const next = noticeNextAt(
      kind,
      n,
      zone,
      reservedAt,
      now,
    );
    return {
      patch: next
        ? {
          notice_attempts: n,
          notice_state: "scheduled",
          notice_next_at: next.at.toISOString(),
          last_call_state: cut(
            `${label} — ${failNote} — ${next.reason}`,
          ),
        }
        : {
          notice_attempts: n,
          notice_state: "failed",
          notice_next_at: null,
          last_call_state: cut(
            `${label} NOT delivered after ${n} call${
              n === 1 ? "" : "s"
            } — needs attention`,
          ),
        },
    };
  };
  if (r.answered) {
    // A message on a machine is not a told guest or a told place, on either
    // side (MESITA-5890): a place that hears "drop the old table" only from
    // its voicemail may keep holding it. One more rung; the last rung counts
    // the message as delivered.
    if (r.voicemail) {
      const next = noticeNextAt(
        kind,
        n,
        zone,
        reservedAt,
        now,
      );
      return {
        patch: next
          ? {
            notice_attempts: n,
            notice_state: "scheduled",
            notice_next_at: next.at.toISOString(),
            outage_retries: 0,
            last_call_state: cut(
              `${label} — voicemail answered; message left, retrying live — ${next.reason}`,
            ),
          }
          : {
            notice_attempts: n,
            notice_state: "done",
            notice_next_at: null,
            outage_retries: 0,
            last_call_state: `${label} delivered — voicemail only`,
          },
      };
    }
    // A pickup nobody spoke on, or a phone menu or recording a1 reported as
    // `machine`, told no one: the notice is not delivered and is retried
    // like a call nobody answered (the same reading as the booking leg,
    // MESITA-5622 / MESITA-5859).
    if (r.machineReported === true || r.machine === true) {
      // The call connected, so a platform-kill streak is over, as on every
      // other answered branch.
      const parked = park(
        r.machineReported === true
          ? "no answer (phone menu or recording)"
          : "no answer (nobody spoke)",
      );
      return { ...parked, patch: { ...parked.patch, outage_retries: 0 } };
    }
    return {
      patch: {
        notice_attempts: n,
        notice_state: "done",
        notice_next_at: null,
        outage_retries: 0,
        last_call_state: `${label} delivered`,
      },
    };
  }
  if (platformKill) {
    const next = outageRetryAt(outageRetries, now);
    return {
      patch: next
        ? {
          outage_retries: outageRetries + 1,
          notice_state: "scheduled",
          notice_next_at: next.at.toISOString(),
          last_call_state: cut(
            `${label} — platform killed the call (code ${r.errorCode}) — ${next.reason}`,
          ),
        }
        : {
          notice_state: "failed",
          notice_next_at: null,
          last_call_state: cut(
            `${label} — platform killed the call — outage persisted; needs attention`,
          ),
        },
    };
  }
  return park(r.final ? "no answer" : "outcome unknown");
}

/** The two notices about a live table (MESITA-4073, MESITA-5918). */
const LIVE_TABLE_NOTICES = ["change_declined", "offer_taken"];

/** The cancel notice owed when a notice about a live table ends on a ticket
 *  that was cancelled while it dialed (MESITA-5925), or null. The side that
 *  did not cancel hears it, as cancelTicket arms it: a place's cancel
 *  (cancelled_by business) owes the guest, any other the place. The engine
 *  reads it too, for such a notice the reaper put back unplaced
 *  (MESITA-5927, call-launch-gates.ts). */
export function cancelOwedAfter(
  t: {
    state: string;
    notice_kind: string | null;
    cancelled_by?: string | null;
  },
): "place_cancel" | "guest_cancel" | null {
  if (t.state !== "cancelled") return null;
  if (!LIVE_TABLE_NOTICES.includes(String(t.notice_kind))) return null;
  return t.cancelled_by === "business" ? "guest_cancel" : "place_cancel";
}

// ── "If we can't book you: App + call me" (MESITA-4188) ─────────────────────
// Pato: "On Rejection (app + call me) (if the reservation is canceled or
// rejected or the request doesn't fit)". A run that ends without a table —
// the place said no, nobody who books answered, or the answer was unclear —
// rings the guest who asked for a call. One rule for every end, this one and
// the sweep's and the launch's (notBookedCall, reservation-dead-end.ts,
// MESITA-5920).

export { NOT_BOOKED_STATES };

function withNotBookedCall(
  d: LegDecision,
  t: OutcomeTicket,
  zone: string | null,
  reservedAt: Date | null,
  now: Date,
): LegDecision {
  const patch = d.patch as Record<string, unknown>;
  const call = notBookedCall(
    patch.state,
    { consumerNotify: t.consumer_notify, zone, reservedAt, now },
    patch.last_call_state,
  );
  if (!call) return d;
  return {
    ...d,
    patch: { ...d.patch, ...call.patch },
    // Inside the window it rings now; held calls wait for the minute cron.
    kickCallback: !call.deferred,
  };
}

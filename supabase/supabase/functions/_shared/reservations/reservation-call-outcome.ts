// How a placed reservation call ENDS (MESITA-3618). The engine
// (internal-reservation-call-place) places a call, saves its
// conversation_id on the ticket and returns: it does not watch the call.
// The outcome arrives by message, through one door with two callers:
//
//   webhook-elevenlabs-post-call          ElevenLabs posts the finished
//                                     conversation (post_call_transcription)
//                                     or a call that never connected
//                                     (call_initiation_failure).
//   cron-reservations-retry  the fallback: a placed call with no
//                                     result yet is read ONCE per sweep (GET
//                                     the conversation), from the first sweep
//                                     after it was placed (MESITA-5564), and
//                                     applied here. Works with no webhook
//                                     secret set.
//
// Both build a CallResult and call applyCallResult. The leg is found by the
// conversation id on the ticket — last_conversation_id (a1, the place call),
// callback_conversation_id (a2, the guest call), notice_conversation_id (the
// cancellation notice), reminder_conversation_id (the reminder) — and only
// while that leg is still AWAITING that very call (attempts_state running /
// callback_state ringing / notice_state running / reminder_state ringing).
// The write is compare-and-swap on run_id + leg state + conversation id, so a
// second delivery, or the webhook racing the cron, changes nothing.
//
// The outcome rules are the ones the poller applied (same codes, same
// patches): a1's reported_verdict (agent-booker-outcome-report, mid-call)
// outranks the post-call analysis; a platform kill (error 1002) parks on the
// outage clock without charging the attempt; a voicemail on a cancel notice,
// either side, earns one more rung, and a notice nobody spoke on or a1
// reported as `machine` is not delivered (MESITA-5890). A pick's notice
// (offer_taken, MESITA-5918) where a1 reported `declined` (the place no longer
// has the time the guest took) ends the ticket unresolved and tells the guest,
// by call too when they asked for one. A notice about a live table
// (change_declined, offer_taken) that ends on a ticket cancelled while it
// dialed arms the cancel notice the cancel itself could not (MESITA-5925).
// With no verdict from
// a1, a booking call
// ends one of two ways, and both use one try while attempts remain and the
// table's time has not passed:
//   - unread: never final, no conversation id, or answered with a callee turn
//     that has text, voicemail flag or not (MESITA-5561, MESITA-5858). A
//     person may have said yes, so the row closes unknown / no_verdict and the
//     next call opens by asking whether the table is already noted
//     (unreadCallNote).
//   - no answer: picked up, and the callee has no turn with text (MESITA-5622:
//     nobody could have said yes), or a1 itself reported `machine` (MESITA-5859:
//     a phone menu or recording that talks and no person came on). The row
//     closes no_answer and the next call opens plainly.
// The guest call after a place confirms or counter-offers is parked due now
// and the engine is kicked with intent callback_retry (the cron wakes it
// within a minute if the kick is lost).
//
// Every outcome also closes the call's row in its leg's log (MESITA-5562,
// call-log.ts): when it ended, how long it lasted, the line it earned and the
// agent's summary. The row is written in the same compare-and-swap patch.
//
// Every outcome also releases the ticket's claim (MESITA-5564): claimed_at is
// the time of a call that is being dialed or is on the line, so it is cleared
// once no leg is (claimHeld). The minute sweep clears the ones a run left
// behind without passing this door.
//
// The module is split by subject (MESITA-7028): the webhook signature
// (call-signature.ts), the call result (call-result.ts), the ticket and its
// legs (call-outcome-legs.ts), the booking leg's decision
// (call-outcome-booking.ts) and the minute sweep's nets
// (call-outcome-sweep.ts). This file keeps the per-leg decision and the door.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import { loadReservationsConfig, RETRY_SEED } from "./reservations-config.ts";
import { PLACE_ZONE_COLUMNS, placeZone } from "../core/local-time.ts";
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
import type { ReservationPatch } from "./reservation-shape.ts";
import { readTicket, writeReservation } from "./reservation-doc.ts";
import { owedNotice } from "./reservation-shape.ts";
import { ticketIdByConversation } from "./reservation-legs-read.ts";
import {
  notifyReservationOutcome,
  type ReservationOutcome,
} from "./reservation-notification.ts";
import { rowPlaceId } from "../places/place-id.ts";
import { readPlaces } from "../places/place-read.ts";
import { asLog, closeEntry, LOG_FIELD } from "./call-log.ts";
import { NOT_BOOKED_STATES, notBookedCall } from "./reservation-dead-end.ts";
import type { CallResult } from "./call-result.ts";
import {
  AWAITING,
  awaitingLeg,
  claimHeld,
  type Leg,
  OUTCOME_TICKET_COLUMNS,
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
  /** retry.expireBeforeMinutes, for a booking call's next try. */
  expireBeforeMinutes: number = RETRY_SEED.expireBeforeMinutes,
): LegDecision {
  const decided = decideLeg(leg, t, r, place, now, expireBeforeMinutes);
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
  expireBeforeMinutes: number,
): LegDecision {
  const zone = placeZone(place);
  const reservedAt = t.reserved_at ? new Date(t.reserved_at) : null;
  const platformKill = r.final && !r.answered && r.status === "failed" &&
    classifyFailedConversation(r.errorCode) === "platform";
  const outageRetries = num(t.outage_retries);

  if (leg === "book") {
    return withNotBookedCall(
      decideBooking(t, r, place, platformKill, now, expireBeforeMinutes),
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
      place?.hours ?? null,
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
        place?.hours ?? null,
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

// ── The door ───────────────────────────────────────────────────────────────

/** What applyCallResult needs from the world — Supabase in production
 *  (supabaseOutcomeStore), an in-memory table in the tests. */
export type OutcomeStore = {
  findByConversation(conversationId: string): Promise<OutcomeTicket | null>;
  place(placeId: string): Promise<OutcomePlace | null>;
  /** Compare-and-swap update; true when the row matched. */
  write(
    id: string,
    patch: ReservationPatch,
    match: Record<string, string>,
  ): Promise<boolean>;
  /** retry.expireBeforeMinutes as Admin › Reservations has it now. */
  expireBeforeMinutes(): Promise<number>;
  notify(
    t: OutcomeTicket,
    place: OutcomePlace | null,
    outcome: ReservationOutcome,
  ): Promise<void>;
  kickCallback(reservationId: string): Promise<void>;
};

type ApplyResult =
  | { applied: true; reservationId: string; leg: Leg; state: string }
  | {
    applied: false;
    reason: "unknown_conversation" | "not_awaiting" | "lost_race";
  };

/** Ids ElevenLabs issues are `conv_…`; anything else never reaches a filter. */
export function cleanConversationId(raw: unknown): string | null {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(raw)
    ? raw
    : null;
}

export async function applyCallResult(
  store: OutcomeStore,
  conversationId: string,
  result: CallResult,
  now: Date = new Date(),
): Promise<ApplyResult> {
  const t = await store.findByConversation(conversationId);
  if (!t) return { applied: false, reason: "unknown_conversation" };
  const leg = awaitingLeg(t, conversationId);
  if (!leg) return { applied: false, reason: "not_awaiting" };
  const placeId = rowPlaceId(t as unknown as Record<string, unknown>);
  const place = placeId ? await store.place(placeId) : null;
  // Only a booking call plans a next try against the expiry line.
  const lead = leg === "book" ? await store.expireBeforeMinutes() : undefined;
  const decision = decideLegOutcome(leg, t, result, place, now, lead);
  const a = AWAITING[leg];
  const match: Record<string, string> = {
    [a.field]: a.state,
    [a.conv]: conversationId,
  };
  if (t.run_id) match.run_id = t.run_id;
  // A notice's outcome is decided on the table's state (MESITA-5925: one
  // cancelled while it dialed owes the cancel instead), so the write lands
  // only on the state it was decided on; a cancel in between answers
  // lost_race and the cron's next read decides again.
  if (leg === "notice") match.state = t.state;
  const ok = await store.write(t.id, decision.patch, match);
  if (!ok) return { applied: false, reason: "lost_race" };
  if (decision.notify) await store.notify(t, place, decision.notify);
  if (decision.kickCallback) await store.kickCallback(t.id);
  const st = (decision.patch as Record<string, unknown>)[a.field];
  return {
    applied: true,
    reservationId: t.id,
    leg,
    state: typeof st === "string" ? st : "",
  };
}

/** The production store. `caller` names the EF for the engine kick. */
export function supabaseOutcomeStore(
  admin: SupabaseClient,
  env: EFEnv,
  caller: string,
): OutcomeStore {
  return {
    async findByConversation(id) {
      // Any of the ticket's four calls (reservation_calls.conversation_id).
      const ticketId = await ticketIdByConversation(admin, id);
      if (!ticketId) return null;
      const { row, error } = await readTicket<OutcomeTicket>(
        admin,
        ticketId,
        OUTCOME_TICKET_COLUMNS,
      );
      if (error) throw new Error(`ticket lookup failed: ${error}`);
      return row;
    },
    async place(placeId) {
      const { data, error } = await readPlaces(
        admin,
        `name, photos, hours, ${PLACE_ZONE_COLUMNS}`,
        { raw: true },
      )
        .eq("id", placeId)
        .maybeSingle();
      // A failed read must not decide the outcome on default hours.
      if (error) throw new Error(`place lookup failed: ${error.message}`);
      return (data ?? null) as OutcomePlace | null;
    },
    async write(id, patch, match) {
      const res = await writeReservation(admin, {
        mode: "update",
        id,
        patch,
        match,
        select: "id",
      });
      return res.ok && !!res.row;
    },
    async expireBeforeMinutes() {
      // A failed read answers the seed (loadReservationsConfig).
      return (await loadReservationsConfig(admin)).retry.expireBeforeMinutes;
    },
    async notify(t, place, outcome) {
      await notifyReservationOutcome(admin, {
        consumerId: t.consumer_id,
        reservationId: t.id,
        referenceCode: t.reference_code ?? null,
        outcome,
        placeName: place?.name ?? null,
        placePhotos: place?.photos ?? null,
      });
    },
    async kickCallback(reservationId) {
      // Best-effort: the cron wakes a due callback within a minute anyway.
      const res = await invokeInternalCaller(
        env,
        caller,
        "internal-reservation-call-place",
        {
          reservation_id: reservationId,
          intent: "callback_retry",
        },
      );
      if (!res.ok) {
        console.error(
          `[call-outcome] callback kick for ${reservationId} failed: ${res.error}`,
        );
      }
    },
  };
}

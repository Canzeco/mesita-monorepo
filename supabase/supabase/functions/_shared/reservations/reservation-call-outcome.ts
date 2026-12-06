// How a placed reservation call ENDS (MESITA-3618). The engine
// (internal-reservation-call-place) places a call, saves its
// conversation_id on the ticket and returns: it no longer watches the call.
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

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { EFEnv } from "../core/auth.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import { loadReservationsConfig, RETRY_SEED } from "./reservations-config.ts";
import { lateTryNote, nextAttemptAt, tryInTime } from "./reservation-retry.ts";
import { PLACE_ZONE_COLUMNS, placeZone } from "../core/local-time.ts";
import {
  deferToCallableHour,
  nextGuestCallAt,
  spentLadderPatch,
} from "./reservation-callback.ts";
import {
  REMINDER_CLEAR,
  REMINDER_MAX_ATTEMPTS,
  reminderParkPatch,
} from "./reservation-reminder.ts";
import {
  classifyFailedConversation,
  noticeNextAt,
  outageRetryAt,
} from "./reservation-run.ts";
import type {
  ReservationAttempt,
  ReservationPatch,
} from "./reservation-doc.ts";
import {
  owedNotice,
  readTicket,
  ticketIdByConversation,
  writeReservation,
} from "./reservation-doc.ts";
import {
  notifyReservationOutcome,
  type ReservationOutcome,
} from "./reservation-notification.ts";
import type { ReservationLegVars } from "./reservation-legs.ts";
import { rowPlaceId } from "../places/place-id.ts";
import { timingSafeEqual } from "../core/timing-safe-equal.ts";
import { readPlaces } from "../places/place-read.ts";
import {
  asLog,
  type CallFacts,
  callFacts,
  closeEntry,
  LOG_FIELD,
  NO_FACTS,
  withEntry,
} from "./call-log.ts";
import {
  deadEndOutcome,
  deadEndPatch,
  NOT_BOOKED_STATES,
  notBookedCall,
} from "./reservation-dead-end.ts";

// ── The signature ──────────────────────────────────────────────────────────

/** ElevenLabs signs `${t}.${rawBody}` (HMAC-SHA256, hex) and sends
 *  `ElevenLabs-Signature: t=<unix secs>,v0=<hex>`. Their own examples reject
 *  a timestamp older than 30 minutes. */
export const SIGNATURE_TOLERANCE_SEC = 30 * 60;

/** Minutes the guest has to pick one of the place's times in the app before
 *  a2 phones them once (MESITA-3958). */
export const COUNTER_OFFER_CALL_DELAY_MIN = 15;

export type SignatureVerdict = { ok: true } | {
  ok: false;
  code: "bad_signature" | "stale_event";
};

export function parseElevenSignature(
  header: string | null,
): { t: number; v0: string[] } | null {
  if (!header) return null;
  let t: number | null = null;
  const v0: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && /^\d+$/.test(v ?? "")) t = Number(v);
    else if (k === "v0" && /^[0-9a-f]{64}$/i.test(v ?? "")) {
      v0.push(v.toLowerCase());
    }
  }
  return t === null || v0.length === 0 ? null : { t, v0 };
}

async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Signs a raw body the way ElevenLabs does; the tests build fixtures with it. */
export async function signElevenPayload(
  secret: string,
  raw: string,
  tSec: number,
): Promise<string> {
  return `t=${tSec},v0=${await hmacHex(secret, `${tSec}.${raw}`)}`;
}

/** A malformed header or no matching v0 is bad_signature; a good signature
 *  older than the tolerance is stale_event. */
export async function verifyElevenSignature(
  raw: string,
  header: string | null,
  secret: string,
  nowSec: number,
  toleranceSec: number = SIGNATURE_TOLERANCE_SEC,
): Promise<SignatureVerdict> {
  const parsed = parseElevenSignature(header);
  if (!parsed) return { ok: false, code: "bad_signature" };
  const want = await hmacHex(secret, `${parsed.t}.${raw}`);
  if (!parsed.v0.some((got) => timingSafeEqual(got, want))) {
    return { ok: false, code: "bad_signature" };
  }
  // Absolute: a signature stamped in the future never expires otherwise. A
  // small skew either way is allowed by the same tolerance.
  if (Math.abs(nowSec - parsed.t) > toleranceSec) {
    return { ok: false, code: "stale_event" };
  }
  return { ok: true };
}

// ── The call result ────────────────────────────────────────────────────────

export type CallResult = {
  /** done or failed: the call is over. Anything else is still live. */
  final: boolean;
  status: string;
  /** Someone (or a machine) picked up: done, or failed after the callee spoke. */
  answered: boolean;
  /** analysis.call_successful ("success" | "failure" | "unknown"), done only. */
  callSuccessful: string | null;
  /** metadata.error.code when the platform killed the call (1002 = credits). */
  errorCode: number | null;
  voicemail: boolean;
  /** Picked up, and the transcript holds no callee turn with text
   *  (MESITA-5622, MESITA-5858): nobody could have said yes, and nobody heard
   *  a notice. A booking call like that is no answer, and so is a cancel
   *  notice (MESITA-5890); a voicemail flag alone is not enough. Absent
   *  reads as false. */
  machine?: boolean;
  /** a1 itself reported `machine` in this call's transcript (its
   *  a1_report_outcome tool call): a phone menu or a recording talked and no
   *  person came on (MESITA-5859). The notice leg reads it here, because a
   *  notice call writes no verdict on the ticket (place-call-report.ts);
   *  the booking leg reads the ticket's reported_verdict. Absent reads as
   *  false. */
  machineReported?: boolean;
  /** a1 reported `declined` in this call's transcript. On a pick's notice
   *  (offer_taken, MESITA-5918) it means the place no longer has the time the
   *  guest took; the notice leg reads it here for the same reason as
   *  machineReported. Absent reads as false. */
  goneReported?: boolean;
  /** Why the result was never read (the cron's give-up only): the read
   *  failed, or the status never became final. Goes on the ticket's note. */
  unread?: string;
  /** Start, duration and the agent's summary, when the conversation was read. */
  facts?: CallFacts;
};

/** The conversation object — the GET /v1/convai/conversations/{id} body and
 *  the post_call_transcription webhook's `data` share this shape. */
export function readConversation(conv: unknown): CallResult {
  const b = (conv ?? {}) as Record<string, unknown>;
  const status = typeof b.status === "string" ? b.status : "unknown";
  const meta = (b.metadata ?? null) as Record<string, unknown> | null;
  const analysis = (b.analysis ?? null) as Record<string, unknown> | null;
  const err = (meta?.error ?? null) as Record<string, unknown> | null;
  const transcript = Array.isArray(b.transcript)
    ? b.transcript as Array<Record<string, unknown>>
    : [];
  const calleeSpoke = transcript.some((t) =>
    t?.role === "user" && typeof t.message === "string" &&
    t.message.trim() !== ""
  );
  // Voicemail: the platform's own voicemail_detection tool call on a turn, or
  // the termination reason saying so (MESITA-5858). What anyone SAID never
  // counts, even if it holds those characters.
  const voicemail = transcript.some((t) =>
    Array.isArray(t?.tool_calls) &&
    (t.tool_calls as Array<Record<string, unknown>>).some((c) =>
      c?.tool_name === "voicemail_detection"
    )
  ) ||
    (typeof meta?.termination_reason === "string" &&
      meta.termination_reason.toLowerCase().includes("voicemail"));
  const final = status === "done" || status === "failed";
  const answered = status === "done" || (status === "failed" && calleeSpoke);
  return {
    final,
    status,
    answered,
    // Only a pickup where the callee has no turn with text is nobody: a person
    // may hide behind a voicemail flag (MESITA-5858), and a transcript that is
    // missing says nothing about who spoke.
    machine: answered && Array.isArray(b.transcript) && !calleeSpoke,
    callSuccessful: analysis && typeof analysis.call_successful === "string"
      ? analysis.call_successful
      : null,
    errorCode: err && typeof err.code === "number" ? err.code : null,
    voicemail,
    machineReported: reportedInTranscript(transcript, "machine"),
    goneReported: reportedInTranscript(transcript, "declined"),
    facts: callFacts(conv),
  };
}

/** Some turn of the transcript holds a1's report of this verdict. */
function reportedInTranscript(
  transcript: Array<Record<string, unknown>>,
  verdict: string,
): boolean {
  return transcript.some((t) =>
    Array.isArray(t?.tool_calls) &&
    (t.tool_calls as Array<Record<string, unknown>>).some((c) =>
      reportsVerdict(c, verdict)
    )
  );
}

/** a1's a1_report_outcome tool call with this verdict. The platform logs the
 *  call's arguments as a JSON string (params_as_json). */
function reportsVerdict(
  c: Record<string, unknown> | null,
  verdict: string,
): boolean {
  if (c?.tool_name !== "a1_report_outcome") return false;
  let params: unknown = c.params ?? null;
  if (typeof c.params_as_json === "string") {
    try {
      params = JSON.parse(c.params_as_json);
    } catch {
      return false;
    }
  }
  return !!params && typeof params === "object" &&
    (params as Record<string, unknown>).verdict === verdict;
}

/** call_initiation_failure: busy / no-answer / unknown — never connected. */
export const INITIATION_FAILURE: CallResult = {
  final: true,
  status: "failed",
  answered: false,
  callSuccessful: null,
  errorCode: null,
  voicemail: false,
};

/** The cron's give-up: still no final result 30 min after the claim. a1 falls
 *  back to its reported verdict; with none, the call counts as an unanswered
 *  attempt (MESITA-5561). */
export const GIVE_UP: CallResult = {
  final: false,
  status: "unknown",
  answered: false,
  callSuccessful: null,
  errorCode: null,
  voicemail: false,
};

/** The give-up, carrying why the result could not be read. */
export function giveUp(why: string): CallResult {
  return { ...GIVE_UP, unread: why };
}

/** Attempt results that mean "the call was placed and Mesita never learned
 *  how it ended": the place may have said yes. */
export const UNREAD_RESULTS: readonly string[] = ["unknown", "no_verdict"];

/** Attempt results that mean "the place gave a1 its answer about this table":
 *  whatever an earlier unread call left open is settled by it. */
export const ANSWERED_RESULTS: readonly string[] = [
  "confirmed",
  "counter_offer",
  "declined",
];

/**
 * The last call that says anything about the table ended unread: no call
 * since has brought the place's answer (MESITA-5619). Once a later call is
 * read (a counter-offer round, say) the place has answered and the question
 * stops. What lies between does not settle it: a call that never rang (a
 * placement failure), one nobody picked up, one the platform killed, or one
 * that never reached someone who books.
 */
export function hadUnreadCall(
  attempts: ReadonlyArray<{ result: string }>,
): boolean {
  for (let i = attempts.length - 1; i >= 0; i--) {
    const result = attempts[i].result;
    if (UNREAD_RESULTS.includes(result)) return true;
    if (ANSWERED_RESULTS.includes(result)) return false;
  }
  return false;
}

/**
 * How the next booking call opens after an unread one. A place that may have
 * said yes is never asked blindly for a second table: a1 first asks whether
 * the reservation is already noted, and only requests it when it is not. The
 * instruction rides `venue_notes`, which a1's prompt follows before asking
 * for the table, ahead of what Mesita already knows about the place.
 *
 * A call that MOVES a table (modificationOf) asks about the new terms: the
 * place may already have moved it, and is then not asked to move it again.
 */
export function unreadCallNote(v: ReservationLegVars): string {
  const open =
    `Mesita ya llamó hace poco por esta misma reservación y no supo cómo terminó esa llamada. Antes de pedir mesa, pregunta si ya tienen anotada una reservación a nombre de ${v.guestName} para el ${v.dateEs} a las ${v.timeEs}${
      v.timeEs.endsWith(".") ? "" : "."
    }`;
  const then = v.modificationOf
    ? `Si ya la tienen, el cambio ya quedó hecho: no pidas moverla ni pidas otra mesa, confirma los datos y regístrala como confirmada. Si no la tienen, pide el cambio como siempre.`
    : `Si ya la tienen, no pidas otra: confirma los datos y regístrala como confirmada. Si no la tienen, pídela como siempre.`;
  const ask = `${open} ${then}`;
  return v.placeNotes ? `${ask} ${v.placeNotes}` : ask;
}

// ── The ticket and its legs ────────────────────────────────────────────────

export type Leg = "book" | "callback" | "notice" | "reminder";

/** Per leg: the column holding its conversation id, its state column, and
 *  the state that means "a call is placed and its result is owed". */
export const AWAITING: Record<
  Leg,
  { conv: string; field: string; state: string }
> = {
  book: {
    conv: "last_conversation_id",
    field: "attempts_state",
    state: "running",
  },
  callback: {
    conv: "callback_conversation_id",
    field: "callback_state",
    state: "ringing",
  },
  notice: {
    conv: "notice_conversation_id",
    field: "notice_state",
    state: "running",
  },
  reminder: {
    conv: "reminder_conversation_id",
    field: "reminder_state",
    state: "ringing",
  },
};

export const OUTCOME_TICKET_COLUMNS =
  "id, consumer_id, reference_code, reserved_at, state, place_id, run_id, claimed_at, attempts, callback_log, notice_log, reminder_log, call_attempts, attempts_planned, attempts_state, last_conversation_id, callback_state, callback_conversation_id, callback_attempts, notice_kind, notice_state, notice_attempts, notice_conversation_id, reminder_state, reminder_conversation_id, outage_retries, modification_of, consumer_notify, confirm_notify, reported_verdict, outcome_note, reported_time, cancelled_by";

export type OutcomeTicket = {
  id: string;
  consumer_id: string;
  reference_code: string | null;
  reserved_at: string;
  state: string;
  place_id?: string | null;
  run_id: string | null;
  claimed_at?: string | null;
  attempts: unknown;
  /** The other three legs' logs (MESITA-5562); absent reads as empty. */
  callback_log?: unknown;
  notice_log?: unknown;
  reminder_log?: unknown;
  call_attempts: number | null;
  attempts_planned: number | null;
  attempts_state: string | null;
  last_conversation_id: string | null;
  callback_state: string | null;
  callback_conversation_id: string | null;
  callback_attempts: number | null;
  notice_kind: string | null;
  notice_state: string | null;
  notice_attempts: number | null;
  notice_conversation_id: string | null;
  reminder_state: string | null;
  reminder_conversation_id: string | null;
  outage_retries: number | null;
  modification_of: string | null;
  consumer_notify: string | null;
  /** "call": a2 phones the guest when the place confirms (MESITA-4187). */
  confirm_notify?: string | null;
  reported_verdict: string | null;
  outcome_note: string | null;
  /** MESITA-3957: the time a1 took inside the guest's window, or null. */
  reported_time?: string | null;
  /** Who called the table off (consumer · business · agent), or null. */
  cancelled_by?: string | null;
};

export type OutcomePlace = {
  name?: string | null;
  photos?: unknown;
  hours?: unknown;
  lng?: number | null;
  /** The place's IANA zone (MESITA-3626) — see placeZone. */
  timezone?: string | null;
};

/** Per leg: the states that hold the ticket's claim — the call is being
 *  dialed or is on the line. Everything else is parked or over. */
export const IN_FLIGHT: Record<
  Leg,
  { field: string; states: readonly string[] }
> = {
  book: { field: "attempts_state", states: ["running"] },
  callback: { field: "callback_state", states: ["calling", "ringing"] },
  notice: { field: "notice_state", states: ["running"] },
  reminder: { field: "reminder_state", states: ["calling", "ringing"] },
};

/** Whether any leg of this ticket is dialing or on the line. Only then does
 *  claimed_at mean something (MESITA-5564). */
export function claimHeld(row: Record<string, unknown>): boolean {
  return (Object.keys(IN_FLIGHT) as Leg[]).some((leg) =>
    IN_FLIGHT[leg].states.includes(String(row[IN_FLIGHT[leg].field]))
  );
}

/** Which leg of this ticket is waiting on this very conversation, or null. */
export function awaitingLeg(
  t: OutcomeTicket,
  conversationId: string,
): Leg | null {
  const row = t as unknown as Record<string, unknown>;
  for (const leg of Object.keys(AWAITING) as Leg[]) {
    const a = AWAITING[leg];
    if (row[a.conv] === conversationId && row[a.field] === a.state) return leg;
  }
  return null;
}

// ── The decision (pure) ────────────────────────────────────────────────────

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
const num = (v: number | null | undefined) => (typeof v === "number" ? v : 0);
const cut = (s: string) => s.slice(0, 200);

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
        // owed call frees them all (offer_release, call-launch.ts) rather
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
 *  (MESITA-5927, call-launch.ts). */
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

function decideBooking(
  t: OutcomeTicket,
  r: CallResult,
  place: OutcomePlace | null,
  platformKill: boolean,
  now: Date,
  expireBeforeMinutes: number,
): LegDecision {
  const zone = placeZone(place);
  const n = num(t.call_attempts);
  // What the launch stamped from Admin › Reservations (retry.maxAttempts).
  const planned = num(t.attempts_planned) || RETRY_SEED.maxAttempts;
  // The next try, when one is left AND it can still ring: before the table's
  // time (MESITA-3958) and, from try 3 on, before the line where the sweep
  // stops trying (MESITA-5640). Otherwise the ticket ends with this call, so
  // the guest is told now and no try is parked that would never ring.
  const planNext = n < planned
    ? nextAttemptAt(place?.hours ?? null, zone, n, now)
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
  const retry = retryUnread("no_verdict", silent);
  if (retry) return retry;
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

export type ApplyResult =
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

// ── The cron's two nets (cron-reservations-retry) ─────────────────

/** A claim older than this whose call was never placed: its worker is dead
 *  (the edge runtime kills a run at ~400 s) and the reaper steps in. A placed
 *  call does not wait for this: it is read from the first sweep. */
export const STALE_CLAIM_MS = 10 * 60_000;
/** A placed call still without a final result this long after its claim is
 *  given up (giveUp): a booking call then counts as an unanswered attempt. */
export const GIVE_UP_AFTER_MS = 30 * 60_000;

/** Whether the reaper may take an unplaced claim: it is older than
 *  STALE_CLAIM_MS, or the ticket carries no claim time at all — a leg in
 *  flight with no clock would otherwise wait forever (MESITA-5564). */
export function claimStale(
  claimedAtIso: string | null | undefined,
  nowMs: number,
): boolean {
  const claimed = claimedAtIso ? Date.parse(claimedAtIso) : NaN;
  return !Number.isFinite(claimed) || nowMs - claimed >= STALE_CLAIM_MS;
}

/**
 * The reaper: a stale claim whose call was NEVER PLACED (the worker died
 * while dialing) goes back to 'scheduled', due now, attempts and
 * reported_verdict intact. A placed call is never on this list — its state
 * plus a conversation id is AWAITING above, and the cron reads it instead.
 */
export const REAP_UNPLACED: ReadonlyArray<{
  leg: Leg;
  field: string;
  states: string[];
  /** Only rows where this conversation column is still null. */
  convNull: string | null;
  patch: ReservationPatch;
}> = [
  {
    leg: "book",
    field: "attempts_state",
    states: ["running"],
    convNull: "last_conversation_id",
    patch: { attempts_state: "scheduled" },
  },
  // 'ringing' means placed; only a claim that never got past 'calling' reaps.
  {
    leg: "callback",
    field: "callback_state",
    states: ["calling"],
    convNull: null,
    patch: { callback_state: "scheduled" },
  },
  {
    leg: "notice",
    field: "notice_state",
    states: ["running"],
    convNull: "notice_conversation_id",
    patch: { notice_state: "scheduled" },
  },
  {
    leg: "reminder",
    field: "reminder_state",
    states: ["calling"],
    convNull: null,
    patch: { reminder_state: "scheduled" },
  },
];

/** Whether a reaper rule would take this row (the query's own semantics). */
export function reaperTakes(row: Record<string, unknown>): boolean {
  return REAP_UNPLACED.some((r) =>
    r.states.includes(String(row[r.field])) &&
    (r.convNull === null || row[r.convNull] == null)
  );
}

/** When this leg's call on the line was placed: its row in the leg's log. */
export function callPlacedAt(t: OutcomeTicket, leg: Leg): string | null {
  const row = t as unknown as Record<string, unknown>;
  const conv = row[AWAITING[leg].conv];
  if (typeof conv !== "string" || conv === "") return null;
  const entry = [...asLog(row[LOG_FIELD[leg]])].reverse().find((e) =>
    e.conversation_id === conv
  );
  return entry?.started_at ?? null;
}

/**
 * What the cron does with a placed call still owed: read the conversation
 * once (this sweep), or give up when it is past GIVE_UP_AFTER_MS. The clock
 * is the claim; with no claim time, the moment the call was placed. A call
 * with neither has no clock to wait on: it is read once and given up at that
 * same read, so it never waits forever (MESITA-5564).
 */
export function owedCallStep(
  claimedAtIso: string | null | undefined,
  nowMs: number,
  placedAtIso: string | null = null,
): "read" | "read_or_give_up" {
  const claimed = claimedAtIso ? Date.parse(claimedAtIso) : NaN;
  const placed = placedAtIso ? Date.parse(placedAtIso) : NaN;
  const since = Number.isFinite(claimed) ? claimed : placed;
  return !Number.isFinite(since) || nowMs - since >= GIVE_UP_AFTER_MS
    ? "read_or_give_up"
    : "read";
}

/**
 * What the minute sweep does with a leg that is dialing or on the line, the
 * queries' own semantics (retry-sweep.ts steps 3 and 3b):
 *   read / read_or_give_up   a placed call: its conversation is read
 *   reap                     never placed, claim stale or missing: rescheduled
 *   dialing                  never placed, claim fresh: its worker is alive
 * Null = the leg is not in flight (or is in a shape the engine never writes:
 * a guest call 'ringing' with no conversation id). Only `dialing` waits, and
 * for at most STALE_CLAIM_MS.
 */
export function inFlightStep(
  leg: Leg,
  t: OutcomeTicket,
  nowMs: number,
): "read" | "read_or_give_up" | "reap" | "dialing" | null {
  const row = t as unknown as Record<string, unknown>;
  const state = String(row[IN_FLIGHT[leg].field]);
  if (!IN_FLIGHT[leg].states.includes(state)) return null;
  const a = AWAITING[leg];
  if (state === a.state && row[a.conv] != null) {
    return owedCallStep(t.claimed_at, nowMs, callPlacedAt(t, leg));
  }
  const rule = REAP_UNPLACED.find((r) => r.leg === leg);
  if (
    !rule || !rule.states.includes(state) ||
    (rule.convNull !== null && row[rule.convNull] != null)
  ) return null;
  return claimStale(t.claimed_at, nowMs) ? "reap" : "dialing";
}

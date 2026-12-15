// What a finished call says (MESITA-3618): the CallResult read off an
// ElevenLabs conversation, the two results with no conversation (initiation
// failure, the cron's give-up), and how the next booking call opens after one
// Mesita never read (MESITA-5619). reservation-call-outcome.ts decides on it.

import type { ReservationLegVars } from "./reservation-legs.ts";
import { type CallFacts, callFacts } from "./call-log.ts";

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
const UNREAD_RESULTS: readonly string[] = ["unknown", "no_verdict"];

/** Attempt results that mean "the place gave a1 its answer about this table":
 *  whatever an earlier unread call left open is settled by it. */
const ANSWERED_RESULTS: readonly string[] = [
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

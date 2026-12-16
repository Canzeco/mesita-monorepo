// One row per call, on every leg (MESITA-5562). Pure: no I/O.
//
// Each of a ticket's four legs (booking, guest call, notice, reminder) keeps
// its own log in reservation_calls.log: `attempts`, `callback_log`,
// `notice_log`, `reminder_log` on the flat ticket. The engine opens a row
// when it dials (call-legs.ts); the outcome door closes it with when the call
// ended, how long it lasted, what it earned and the agent's summary
// (reservation-call-outcome.ts). A call that never reached the line (a
// placement the provider refused) is one closed row.
//
// The row is the record of why a ticket ended. A leg's `note` is rewritten by
// that leg's next step; a closed row is never rewritten.

import type { ReservationAttempt } from "./reservation-shape.ts";

/** The legs, as the outcome door names them. */
type LogLeg = "book" | "callback" | "notice" | "reminder";

/** Each leg's log, by its flat field. */
export const LOG_FIELD: Record<LogLeg, "attempts" | "callback_log" | "notice_log" | "reminder_log"> = {
  book: "attempts",
  callback: "callback_log",
  notice: "notice_log",
  reminder: "reminder_log",
};

/** A leg keeps its newest rows. A reschedule keeps the booking rows too
 *  (keepForNewRound), so a ticket rescheduled over and over drops its oldest
 *  rows here instead of growing without bound. */
export const LOG_CAP = 30;
const SUMMARY_MAX = 600;
const OUTCOME_MAX = 200;

/** What the ElevenLabs conversation says about the call itself. */
export type CallFacts = {
  startedAt: string | null;
  durationSecs: number | null;
  summary: string | null;
};

export const NO_FACTS: CallFacts = { startedAt: null, durationSecs: null, summary: null };

/** Reads the facts from a conversation object: the GET body and the
 *  post_call_transcription webhook's `data` share the shape. */
export function callFacts(conv: unknown): CallFacts {
  const b = (conv ?? {}) as Record<string, unknown>;
  const meta = (b.metadata ?? null) as Record<string, unknown> | null;
  const analysis = (b.analysis ?? null) as Record<string, unknown> | null;
  const start = meta?.start_time_unix_secs;
  const secs = meta?.call_duration_secs;
  const summary = analysis?.transcript_summary;
  return {
    startedAt: typeof start === "number" && Number.isFinite(start) && start > 0
      ? new Date(start * 1000).toISOString()
      : null,
    durationSecs: typeof secs === "number" && Number.isFinite(secs) && secs >= 0 ? Math.round(secs) : null,
    summary: typeof summary === "string" && summary.trim() !== "" ? summary.trim().slice(0, SUMMARY_MAX) : null,
  };
}

/** A stored log as rows; anything that is not a row is dropped. */
export function asLog(v: unknown): ReservationAttempt[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((e): e is ReservationAttempt =>
      typeof e === "object" && e !== null && !Array.isArray(e) &&
      typeof (e as ReservationAttempt).n === "number" &&
      typeof (e as ReservationAttempt).started_at === "string" &&
      typeof (e as ReservationAttempt).result === "string"
    )
    .map((e) => ({ ...e, conversation_id: typeof e.conversation_id === "string" ? e.conversation_id : null }));
}

const capped = (log: ReservationAttempt[]) => log.length > LOG_CAP ? log.slice(log.length - LOG_CAP) : log;

/** The number the leg's next row takes: one past the highest in the log, so
 *  no two rows of a leg share one (MESITA-5654). It counts rows, not charged
 *  tries: a retry after a call the platform killed, and the first call after
 *  a reschedule, each take the next number. */
export function nextRowNumber(log: ReadonlyArray<{ n: number }>): number {
  return log.reduce((max, e) => (e.n > max ? e.n : max), 0) + 1;
}
const nextN = nextRowNumber;

/** Drops the oldest rows past LOG_CAP, in place (the booking run keeps one
 *  array across its writes). */
export function capInPlace(log: ReservationAttempt[]): void {
  if (log.length > LOG_CAP) log.splice(0, log.length - LOG_CAP);
}
const line = (s: string | null | undefined) => (typeof s === "string" && s !== "" ? s.slice(0, OUTCOME_MAX) : null);

/** A call was placed and is on the line: one open row. */
export function openEntry(
  log: ReservationAttempt[],
  conversationId: string,
  now: Date = new Date(),
): ReservationAttempt[] {
  return capped([
    ...log,
    { n: nextN(log), started_at: now.toISOString(), conversation_id: conversationId, result: "ringing" },
  ]);
}

/** A call that ended where it was placed (refused by the provider, or placed
 *  with no id to follow): one closed row. */
export function failedEntry(
  log: ReservationAttempt[],
  result: string,
  outcome: string,
  now: Date = new Date(),
): ReservationAttempt[] {
  const at = now.toISOString();
  return capped([
    ...log,
    {
      n: nextN(log),
      started_at: at,
      conversation_id: null,
      result: result.slice(0, 160),
      ended_at: at,
      duration_secs: null,
      outcome: line(outcome),
      summary: null,
    },
  ]);
}

function rowOf(rows: ReservationAttempt[], conversationId: string): number {
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].conversation_id === conversationId) return i;
  }
  return -1;
}

/**
 * The log with a row for this conversation: a copy, plus a new open row when
 * the call has none (placed before this log existed, or its row was lost).
 * The booking decision calls it before it sets the row's result, so a call
 * that was read never closes as "unknown" (MESITA-5654).
 */
export function withEntry(
  log: ReservationAttempt[],
  conversationId: string,
  facts: CallFacts = NO_FACTS,
  now: Date = new Date(),
): ReservationAttempt[] {
  const rows = log.map((e) => ({ ...e }));
  if (rowOf(rows, conversationId) >= 0) return rows;
  rows.push({
    n: nextN(rows),
    started_at: facts.startedAt ??
      (facts.durationSecs !== null
        ? new Date(now.getTime() - facts.durationSecs * 1000).toISOString()
        : now.toISOString()),
    conversation_id: conversationId,
    result: "unknown",
  });
  return rows;
}

// -- A reschedule (MESITA-5654) ----------------------------------------------
// The guest's new terms start a new booking round. The earlier rows stay:
// they are the record of what was already asked of the place. Each is marked
// `earlier_round`, so the new round reads as a fresh start (the "already
// noted?" opening looks at this round's calls only), and a call still open
// is closed where it stands: its run was orphaned, so no result will land.

export const SUPERSEDED_OUTCOME = "rescheduled by the guest before this call's result was read";

/** The booking log a reschedule writes: every earlier row kept, closed. */
export function keepForNewRound(log: ReservationAttempt[], now: Date = new Date()): ReservationAttempt[] {
  return capped(log.map((e) => {
    const row: ReservationAttempt = { ...e, earlier_round: true };
    // Open = still dialing or ringing. A row closed before `ended_at`
    // existed has a result and no end: it keeps what it says.
    if (row.result === "dialing" || row.result === "ringing") {
      row.result = "superseded";
      row.ended_at = now.toISOString();
      row.duration_secs = null;
      row.outcome = SUPERSEDED_OUTCOME;
      row.summary = null;
    }
    return row;
  }));
}

/** The rows of the booking round in progress: those after the last
 *  reschedule. */
export function thisRound(log: ReservationAttempt[]): ReservationAttempt[] {
  return log.filter((e) => e.earlier_round !== true);
}

/** When this round's first counted call rang, or null before it: a call the
 *  platform killed uses no try, so the round starts at the next one. */
export function firstCallOfRound(log: ReservationAttempt[]): Date | null {
  const first = thisRound(log).find((e) => e.result !== "platform_killed");
  const at = Date.parse(first?.started_at ?? "");
  return Number.isFinite(at) ? new Date(at) : null;
}

/**
 * Closes the row of this conversation with how the call ended. A call with
 * no row (placed before this log existed) gets one. `result` is left as it
 * is when not given: the booking leg sets its own (decideBooking, on a row
 * withEntry guarantees).
 *
 * ended_at is the call's own end when ElevenLabs gives its start and
 * duration; otherwise the moment the outcome was applied.
 */
export function closeEntry(
  log: ReservationAttempt[],
  conversationId: string,
  end: { result?: string; outcome: string | null | undefined; facts?: CallFacts; now?: Date },
): ReservationAttempt[] {
  const now = end.now ?? new Date();
  const facts = end.facts ?? NO_FACTS;
  const rows = withEntry(log, conversationId, facts, now);
  const row = rows[rowOf(rows, conversationId)];
  const startMs = Date.parse(facts.startedAt ?? "");
  const endedMs = Number.isFinite(startMs) && facts.durationSecs !== null
    ? startMs + facts.durationSecs * 1000
    : now.getTime();
  if (end.result) row.result = end.result;
  row.ended_at = new Date(endedMs).toISOString();
  row.duration_secs = facts.durationSecs;
  row.outcome = line(end.outcome);
  row.summary = facts.summary;
  return capped(rows);
}

// ── Reading the four legs (Manage › Reservations) ──────────────────────────

/** The operator's name for each stored call kind. */
const LEG_OF_KIND = {
  attempt: "booking",
  callback: "guest_call",
  notice: "notice",
  reminder: "reminder",
} as const;

type CallLegView = {
  leg: typeof LEG_OF_KIND[keyof typeof LEG_OF_KIND];
  /** A notice's kind: place_cancel, guest_cancel or change_declined. */
  subkind: string | null;
  status: string;
  /** This leg's own last line; another leg's step never rewrites it. */
  note: string | null;
  /** One row per call, oldest first. */
  entries: ReservationAttempt[];
};

/** One ticket's four legs, in call order, from its reservation_calls rows.
 *  A leg with no row yet reads as it does before its first write. */
export function callLegViews(
  calls: ReadonlyArray<{ kind: string; subkind: string | null; status: string; note: string | null; log: unknown }>,
): CallLegView[] {
  return (Object.keys(LEG_OF_KIND) as Array<keyof typeof LEG_OF_KIND>).map((kind) => {
    const c = calls.find((r) => r.kind === kind);
    return {
      leg: LEG_OF_KIND[kind],
      subkind: c?.subkind ?? null,
      status: c?.status ?? (kind === "attempt" || kind === "reminder" ? "idle" : "none"),
      note: c?.note ?? null,
      entries: asLog(c?.log),
    };
  });
}

// ── The cron's moot sweeps ─────────────────────────────────────────────────
// A reminder or a notice about a slot that already passed is skipped, not
// called. Each patch names its own leg's status, so splitPatch puts the note
// on that leg's call and nowhere else: the booking call keeps the line that
// says why the ticket ended (call-log.test.ts pins it).

export const MOOT_NOTICE_PATCH = {
  notice_state: "skipped",
  notice_next_at: null,
  last_call_state: "cancel notice skipped — the slot already passed",
} as const;

export const MOOT_REMINDER_PATCH = {
  reminder_state: "skipped",
  reminder_at: null,
  last_call_state: "reminder skipped — the slot already passed",
} as const;

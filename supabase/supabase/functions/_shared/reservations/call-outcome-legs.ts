// The ticket a call outcome lands on and its four legs (MESITA-3618): which
// column holds each leg's conversation id and the state that means its result
// is owed (AWAITING), and the states that hold the ticket's claim (IN_FLIGHT,
// MESITA-5564). reservation-call-outcome.ts, call-outcome-decide.ts and
// call-outcome-sweep.ts read them.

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

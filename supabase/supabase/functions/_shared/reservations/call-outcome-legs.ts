// The ticket a call outcome lands on and its two legs (MESITA-3618, the guest
// legs removed in MESITA-7295): which
// column holds each leg's conversation id and the state that means its result
// is owed (AWAITING), and the states that hold the ticket's claim (IN_FLIGHT,
// MESITA-5564). reservation-call-outcome.ts, call-outcome-decide.ts and
// call-outcome-sweep.ts read them.

// ── The ticket and its legs ────────────────────────────────────────────────

export type Leg = "book" | "notice";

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
  notice: {
    conv: "notice_conversation_id",
    field: "notice_state",
    state: "running",
  },
};

export const OUTCOME_TICKET_COLUMNS =
  "id, consumer_id, reference_code, reserved_at, state, place_id, run_id, claimed_at, attempts, notice_log, call_attempts, attempts_planned, attempts_state, last_conversation_id, notice_kind, notice_state, notice_attempts, notice_conversation_id, outage_retries, modification_of, reported_verdict, outcome_note, reported_time, cancelled_by";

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
  /** The notice leg's log (MESITA-5562); absent reads as empty. */
  notice_log?: unknown;
  call_attempts: number | null;
  attempts_planned: number | null;
  attempts_state: string | null;
  last_conversation_id: string | null;
  notice_kind: string | null;
  notice_state: string | null;
  notice_attempts: number | null;
  notice_conversation_id: string | null;
  outage_retries: number | null;
  modification_of: string | null;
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
  notice: { field: "notice_state", states: ["running"] },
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

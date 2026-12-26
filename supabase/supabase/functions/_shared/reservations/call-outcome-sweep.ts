// The minute sweep's view of a leg in flight (cron-reservations-retry,
// retry-sweep.ts): reap a claim whose call was never placed, read a placed
// call still owed, give it up past GIVE_UP_AFTER_MS (MESITA-5564).

import type { ReservationPatch } from "./reservation-shape.ts";
import { asLog, LOG_FIELD } from "./call-log.ts";
import { AWAITING, type Leg, type OutcomeTicket } from "./call-outcome-legs.ts";

// ── The cron's two nets (cron-reservations-retry) ─────────────────

/** A claim older than this whose call was never placed: its worker is dead
 *  (the edge runtime kills a run at ~400 s) and the reaper steps in
 *  (reapUnplacedClaims, reservation-doc.ts); so does a leg in flight with no
 *  claim time at all, which would otherwise wait forever (MESITA-5564). A
 *  placed call does not wait for this: it is read from the first sweep. */
export const STALE_CLAIM_MS = 10 * 60_000;
/** A placed call still without a final result this long after its claim is
 *  given up (giveUp): a booking call then counts as an unanswered attempt. */
const GIVE_UP_AFTER_MS = 30 * 60_000;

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
  {
    leg: "notice",
    field: "notice_state",
    states: ["running"],
    convNull: "notice_conversation_id",
    patch: { notice_state: "scheduled" },
  },
];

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

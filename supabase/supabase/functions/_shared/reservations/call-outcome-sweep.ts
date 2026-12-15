// The minute sweep's view of a leg in flight (cron-reservations-retry,
// retry-sweep.ts): reap a claim whose call was never placed, read a placed
// call still owed, give it up past GIVE_UP_AFTER_MS (MESITA-5564).

import type { ReservationPatch } from "./reservation-shape.ts";
import { asLog, LOG_FIELD } from "./call-log.ts";
import {
  AWAITING,
  IN_FLIGHT,
  type Leg,
  type OutcomeTicket,
} from "./call-outcome-legs.ts";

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
function claimStale(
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

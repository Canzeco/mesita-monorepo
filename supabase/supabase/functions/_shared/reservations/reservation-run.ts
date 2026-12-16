// Run discipline for the Reservationist engine — the pure decisions behind
// docs/voice-agent/retry-protocol.md's "platform failures never burn attempts" and the
// per-leg notice cap. No clock, no DB, no fetch — testable like the ladder.
//
// WHY the platform/target split exists: a call reads status=failed both when
// the PLACE doesn't pick up (a real protocol event — burn an attempt) and when
// ELEVENLABS ITSELF kills it (quota error 1002, 5xx — our outage, not their
// silence). Charging both against the ticket would let one credit dip mark
// live reservations "unreachable" while blaming the place, so a platform
// failure parks on ITS OWN backoff (outage_retries) and the protocol
// ladder resumes untouched once the platform recovers.

import { nextGuestCallAt } from "./reservation-callback.ts";
import { zoneDay } from "../core/local-time.ts";

/** Attempts a1 gets to deliver a place-release notice (leg 5). */
export const PLACE_NOTICE_ATTEMPTS = 2;
/** The second one rings this long after the first. */
const PLACE_NOTICE_RETRY_MIN = 5;

/** Outage backoff: 15 min doubling to a 4 h ceiling, capped at 8 parks. */
export const OUTAGE_MAX_RETRIES = 8;
const OUTAGE_BASE_MIN = 15;
const OUTAGE_CEIL_MIN = 240;

/**
 * Classify a PLACEMENT failure (the POST itself failed — no conversation
 * exists to inspect). HTTP auth/quota/rate/server trouble is ours; 4xx
 * validation (bad number, bad agent) is a data problem the retry ladder
 * should surface normally.
 */
export function classifyPlacementFailure(httpStatus: number | null): "platform" | "target" {
  if (httpStatus === null || httpStatus === 0) return "platform"; // network
  if (httpStatus === 401 || httpStatus === 402 || httpStatus === 403 || httpStatus === 429) {
    return "platform";
  }
  if (httpStatus >= 500) return "platform";
  return "target";
}

/**
 * Classify a conversation that reached status=failed. Known platform error
 * codes mean ElevenLabs killed it; anything else (or no code) is treated as
 * the callee not answering — the conservative default, because real
 * no-answers are the common case. Extend the set as codes are observed in
 * conversation metadata (`transcript` mode shows them).
 */
const PLATFORM_ERROR_CODES = new Set([1002]); // 1002 = out of credits (observed 2026-08-02)
export function classifyFailedConversation(errorCode: number | null): "platform" | "target" {
  return errorCode !== null && PLATFORM_ERROR_CODES.has(errorCode) ? "platform" : "target";
}

/**
 * When a platform-failed call may try again — or null once the outage budget
 * is spent (→ badge-visible error state; a persistent outage must not retry
 * forever, especially on cancel notices which have no natural expiry).
 * Jitter (±20%) keeps a recovered platform from being re-slammed by a
 * synchronized cohort of parked tickets.
 */
export function outageRetryAt(
  outageRetries: number,
  now: Date = new Date(),
  jitter: () => number = Math.random,
): { at: Date; reason: string } | null {
  if (outageRetries >= OUTAGE_MAX_RETRIES) return null;
  const base = Math.min(OUTAGE_BASE_MIN * 2 ** outageRetries, OUTAGE_CEIL_MIN);
  const jittered = base * (0.8 + 0.4 * jitter());
  return {
    at: new Date(now.getTime() + jittered * 60_000),
    reason: `platform outage — retry ${outageRetries + 1}/${OUTAGE_MAX_RETRIES} in ~${
      Math.round(jittered)
    } min (attempt NOT charged)`,
  };
}

/**
 * When the next cancel-notice call may fire (docs/voice-agent/reservation-calls.md
 * steps 5/6) — the place side retries in five minutes, open or closed
 * (MESITA-5009), up to its cap; the guest side rides the guest ladder.
 * Extracted from the engine so the one decision that dials real places is
 * provable without a phone.
 */
export function noticeNextAt(
  kind: "place_cancel" | "guest_cancel",
  attemptsDone: number,
  placeZone: string | null,
  reservedAt: Date | null,
  now: Date = new Date(),
): { at: Date; reason: string } | null {
  if (kind === "place_cancel") {
    if (attemptsDone >= PLACE_NOTICE_ATTEMPTS) return null;
    // Whatever the hours: only the booking retries wait for the place to
    // open (reservation-retry.ts).
    return {
      at: new Date(now.getTime() + PLACE_NOTICE_RETRY_MIN * 60_000),
      reason: `retrying in ${PLACE_NOTICE_RETRY_MIN} min`,
    };
  }
  return nextGuestCallAt(attemptsDone, placeZone, reservedAt, now);
}

/**
 * The day the per-place call meter counts a call on: the place's own
 * calendar day (MESITA-3626), so 7 p.m. in Mexico City is that day's call
 * and not the next UTC day's. Passed to reservation_call_counter_bump.
 */
export function placeCallDay(placeZone: string, now: Date = new Date()): string {
  return zoneDay(now, placeZone);
}

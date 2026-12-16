// THE RETRY PROTOCOL: how many booking calls a ticket gets, when the next one
// fires, and when a ticket stops waiting (Pato, 2026-12-16, MESITA-7159).
//
//   the first call rings now, open or closed (MESITA-5009)
//
//   booked while the place is open      booked while it is closed
//   ──────────────────────────────      ──────────────────────────────────
//   call 1   now                        call 1   now
//   call 2   15 minutes later           call 2   30 minutes after it opens
//   end                                 call 3   15 minutes later
//                                       end
//
// The three numbers are Admin › Configurations › Reservations (`retry`):
// calls per reservation (3, `maxAttempts`), minutes between tries (15,
// `betweenMinutes`) and minutes after opening (30, `afterOpeningMinutes`).
// `maxAttempts` is the closed count; a place called while open gets one call
// fewer, because the call to a closed place is the extra one (callsAllowed).
//
// The edges:
//   - a try never rings a closed place, except the first. When the place is
//     closed now, or will be when the next try is due, that try waits for
//     the minutes after opening (nextAttemptAt);
//   - how many calls a round gets is fixed by its FIRST call. A place that
//     closes after it still gets two; one that opens while the ticket waits
//     still gets three;
//   - no usable hours reads as open: Mesita would rather try than park a
//     table on missing data;
//   - a table's time stops everything, and from the third call on so does the
//     give-up line, `retry.expireBeforeMinutes` before the table
//     (pastExpiryLine, MESITA-5563). A try that would ring past it is never
//     parked: the ticket ends with the call before it (tryInTime, MESITA-5640);
//   - new terms from the guest start a new round, counted from its own first
//     call (thisRound in call-log.ts);
//   - a platform outage rides its own clock and uses no try (reservation-run.ts).
//
// A run can't sleep that long (the edge runtime dies at ~400s), so the
// engine PARKS the ticket with `next_attempt_at` and a pg_cron poller
// (cron-reservations-retry) wakes it. This module is the pure scheduling
// math, testable without a clock or a DB.
//
// Hours come from `places.hours` (the normalised WeeklyHours jsonb) and the
// wall clock from the place's zone (_shared/core/local-time.ts placeZone).

import { DAY_KEYS, isOpenAt, localClock, toMinutes, type WeeklyHours } from "../core/local-time.ts";

/** The protocol's numbers this module reads (RetryConfig has them all). */
export type RetryTiming = { betweenMinutes: number; afterOpeningMinutes: number };

/**
 * Minutes from `at` until the place's next opening, scanning up to a week
 * ahead. 0 when it is open at `at`; null when the hours are unusable or the
 * place never opens.
 *
 * Works in LOCAL minute deltas added to the instant, so no local-date → UTC
 * construction is needed. A DST jump inside the window can skew it by an
 * hour; most of Mexico has had no DST since 2022.
 */
function minutesUntilNextOpening(hours: unknown, zone: string | null, at: Date): number | null {
  if (!hours || typeof hours !== "object") return null;
  const clock = localClock(zone, at);
  if (!clock) return null;
  const week = hours as WeeklyHours;
  if (!DAY_KEYS.some((k) => Array.isArray(week[k]) && week[k].length > 0)) return null;
  if (isOpenAt(hours, clock.weekday, clock.minutes) === true) return 0;

  const todayIdx = DAY_KEYS.indexOf(clock.weekday as (typeof DAY_KEYS)[number]);
  if (todayIdx < 0) return null;

  for (let d = 0; d <= 7; d++) {
    const day = DAY_KEYS[(todayIdx + d) % 7];
    const opens = (week[day] ?? [])
      .map((r) => toMinutes(r?.open))
      .filter((v): v is number => v !== null)
      // Today only counts openings still ahead.
      .filter((v) => (d === 0 ? v > clock.minutes : true))
      .sort((a, b) => a - b);
    if (opens.length > 0) return d * 1440 + opens[0] - clock.minutes;
  }
  return null;
}

const hoursFromNow = (at: Date, now: Date) => Math.round((at.getTime() - now.getTime()) / 360_000) / 10;

/**
 * `at` when the place is open then (or has no usable hours); otherwise
 * `afterOpeningMinutes` after its next opening. For a call that is already
 * due at a known instant: every retry, and a call held by the daily
 * place-call cap.
 */
export function atOrAfterOpening(
  hours: unknown,
  zone: string | null,
  at: Date,
  afterOpeningMinutes: number,
): { at: Date; open: "open" | "unknown" | "closed" } {
  const until = minutesUntilNextOpening(hours, zone, at);
  if (until === null) return { at, open: "unknown" };
  if (until === 0) return { at, open: "open" };
  return { at: new Date(at.getTime() + (until + afterOpeningMinutes) * 60_000), open: "closed" };
}

/**
 * How many calls a round gets, from its first one: `maxAttempts` when that
 * call rang a closed place, one fewer when it rang an open one (or one with
 * no usable hours), and never less than one. The launch stamps it on the
 * ticket (attempts_planned) at every wake.
 */
export function callsAllowed(
  hours: unknown,
  zone: string | null,
  firstCallAt: Date,
  maxAttempts: number,
): number {
  const closed = atOrAfterOpening(hours, zone, firstCallAt, 0).open === "closed";
  return closed ? maxAttempts : Math.max(1, maxAttempts - 1);
}

/**
 * The instant the next booking call should fire. The caller decides whether
 * a next try exists at all (callsAllowed) and whether it still lands before
 * the table's time (tryInTime).
 */
export function nextAttemptAt(
  hours: unknown,
  zone: string | null,
  timing: RetryTiming,
  now: Date = new Date(),
): { at: Date; reason: string } {
  const { betweenMinutes: between, afterOpeningMinutes: after } = timing;
  const here = atOrAfterOpening(hours, zone, now, after);
  if (here.open === "closed") {
    return {
      at: here.at,
      reason: `closed — retrying ${after} min after it opens (in ${hoursFromNow(here.at, now)} h)`,
    };
  }
  const later = atOrAfterOpening(hours, zone, new Date(now.getTime() + between * 60_000), after);
  if (later.open === "closed") {
    return {
      at: later.at,
      reason: `closing — retrying ${after} min after it opens again (in ${hoursFromNow(later.at, now)} h)`,
    };
  }
  return { at: later.at, reason: `retrying in ${between} min` };
}

/** The calls the give-up line never stops: the first and the second. */
const CALLS_BEFORE_LINE = 2;

/**
 * Has a waiting ticket reached the line where Mesita stops trying? True when
 * the booking is still pending, parked for a retry (no call on the line, no
 * offer waiting on the guest), the first two calls have rung, and the
 * table's time is less than `expireBeforeMinutes` away.
 *
 * A table asked for inside that window (tonight at 8, asked at 7) still gets
 * its first two calls: without them a short-notice request would end
 * before the place was rung twice. The table's own time bounds those
 * (beforeTable in call-outcome-booking.ts).
 */
export function pastExpiryLine(
  t: { state: string; attempts_state: string; call_attempts: number; reserved_at: string },
  expireBeforeMinutes: number,
  now: Date = new Date(),
): boolean {
  if (t.state !== "pending" || t.attempts_state !== "scheduled") return false;
  if (t.call_attempts < CALLS_BEFORE_LINE) return false;
  const table = Date.parse(t.reserved_at);
  if (!Number.isFinite(table)) return false;
  return table - expireBeforeMinutes * 60_000 < now.getTime();
}

/**
 * May a try set for `at` be parked, after `attemptsDone` tries have rung?
 * Never at or after the table's time (MESITA-3958). From the third call on, only
 * before the expiry line, `expireBeforeMinutes` before the table: the sweep
 * would end the ticket at that line anyway, so a try parked past it never
 * rings and the guest reads Pending for nothing (MESITA-5640). A try exactly
 * on the line counts as late: the sweep that would wake it ends it first.
 * The second call is bound by the table's time alone, as in pastExpiryLine.
 */
export function tryInTime(
  at: Date,
  reservedAt: string | null | undefined,
  attemptsDone: number,
  expireBeforeMinutes: number,
): boolean {
  const table = reservedAt ? Date.parse(reservedAt) : NaN;
  if (!Number.isFinite(table)) return true;
  if (at.getTime() >= table) return false;
  if (attemptsDone < CALLS_BEFORE_LINE) return true;
  return at.getTime() < table - expireBeforeMinutes * 60_000;
}

/** Why a try set for `at` is not parked (tryInTime said no), for the note. */
export function lateTryNote(
  at: Date,
  reservedAt: string | null | undefined,
  expireBeforeMinutes: number,
): string {
  const table = reservedAt ? Date.parse(reservedAt) : NaN;
  return Number.isFinite(table) && at.getTime() >= table
    ? "the table's time would pass before the retry"
    : `the next try would ring less than ${expireBeforeMinutes} min before the table's time`;
}

/**
 * Is a waiting ticket parked on a try that can no longer ring in time? The
 * sweep ends it at once instead of at the expiry line (MESITA-5640): tickets
 * parked before the outcome path learned the rule, or whose lead was raised
 * on Admin › Reservations after they were parked.
 */
export function parkedOutOfTime(
  t: {
    state: string;
    attempts_state: string;
    call_attempts: number;
    reserved_at: string;
    next_attempt_at: string | null;
  },
  expireBeforeMinutes: number,
): boolean {
  if (t.state !== "pending" || t.attempts_state !== "scheduled") return false;
  if (t.call_attempts < CALLS_BEFORE_LINE) return false;
  const at = t.next_attempt_at ? Date.parse(t.next_attempt_at) : NaN;
  if (!Number.isFinite(at)) return false;
  return !tryInTime(new Date(at), t.reserved_at, t.call_attempts, expireBeforeMinutes);
}

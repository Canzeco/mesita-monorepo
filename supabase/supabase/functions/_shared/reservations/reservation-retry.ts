// THE RETRY PROTOCOL: when the next booking call fires, and when a ticket
// stops waiting (Genesis K2, MESITA-5563).
//
//   try 1   now, open or closed (MESITA-5009 stands for the first call)
//   try 2   5 minutes after try 1, open or closed
//   try 3   30 minutes after the place next opens; when it is open now,
//           30 minutes from now
//   try 4+  every 30 minutes while the place is open; when it closes first,
//           30 minutes after it opens again
//   stop    after the configured number of tries (Admin › Reservations,
//           `retry.maxAttempts`), or when the ticket is still unconfirmed
//           `retry.expireBeforeMinutes` before the table's time: it ends as
//           expired and the guest is told (pastExpiryLine; the minute cron
//           applies it, retry-sweep.ts step 1). A try that would itself
//           ring past that line is never parked: the ticket ends when the
//           call before it ends (tryInTime, MESITA-5640)
//
// This reverses MESITA-5009 ("call even when the place is closed") for try 3
// onward: a place that did not pick up twice in five minutes is probably
// closed, and ringing it every half hour all night books nothing. A place
// with no usable hours on file is treated as open: Mesita would rather try
// than park a table on missing data.
//
// A run can't sleep that long (the edge runtime dies at ~400s), so the
// engine PARKS the ticket with `next_attempt_at` and a pg_cron poller
// (cron-reservations-retry) wakes it. This module is the pure scheduling
// math, testable without a clock or a DB.
//
// Hours come from `places.hours` (the normalised WeeklyHours jsonb) and the
// wall clock from the place's zone (_shared/core/local-time.ts placeZone).

import { DAY_KEYS, isOpenAt, localClock, toMinutes, type WeeklyHours } from "../core/local-time.ts";

/** Try 2 rings this long after try 1. */
export const SECOND_TRY_MINUTES = 5;
/** A closed place is rung this long after it next opens. */
export const AFTER_OPENING_MINUTES = 30;
/** Tries 3 and later are this far apart while the place is open. */
export const OPEN_RETRY_MINUTES = 30;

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
 * `at` when the place is open then (or has no usable hours); otherwise 30
 * minutes after its next opening. For a call that is already due at a known
 * instant: tries 3 and later, and a call held by the daily place-call cap.
 */
export function atOrAfterOpening(
  hours: unknown,
  zone: string | null,
  at: Date,
): { at: Date; open: "open" | "unknown" | "closed" } {
  const until = minutesUntilNextOpening(hours, zone, at);
  if (until === null) return { at, open: "unknown" };
  if (until === 0) return { at, open: "open" };
  return { at: new Date(at.getTime() + (until + AFTER_OPENING_MINUTES) * 60_000), open: "closed" };
}

/**
 * The instant the next booking call should fire, after `attemptsDone` tries
 * have rung. The caller decides whether a next try exists at all (the
 * configured maximum) and whether it still lands before the table's time.
 */
export function nextAttemptAt(
  hours: unknown,
  zone: string | null,
  attemptsDone: number,
  now: Date = new Date(),
): { at: Date; reason: string } {
  if (attemptsDone <= 1) {
    return {
      at: new Date(now.getTime() + SECOND_TRY_MINUTES * 60_000),
      reason: `retrying in ${SECOND_TRY_MINUTES} min`,
    };
  }
  const here = atOrAfterOpening(hours, zone, now);
  if (here.open === "closed") {
    return {
      at: here.at,
      reason: `closed — retrying ${AFTER_OPENING_MINUTES} min after it opens (in ${hoursFromNow(here.at, now)} h)`,
    };
  }
  const later = atOrAfterOpening(hours, zone, new Date(now.getTime() + OPEN_RETRY_MINUTES * 60_000));
  if (later.open === "closed") {
    return {
      at: later.at,
      reason: `closing — retrying ${AFTER_OPENING_MINUTES} min after it opens again (in ${
        hoursFromNow(later.at, now)
      } h)`,
    };
  }
  return {
    at: later.at,
    reason: here.open === "unknown"
      ? `no hours on file — retrying in ${OPEN_RETRY_MINUTES} min`
      : `open — retrying in ${OPEN_RETRY_MINUTES} min`,
  };
}

/** The two tries that ring whatever the clock says: now, and 5 minutes later. */
export const IMMEDIATE_TRIES = 2;

/**
 * Has a waiting ticket reached the line where Mesita stops trying? True when
 * the booking is still pending, parked for a retry (no call on the line, no
 * offer waiting on the guest), both immediate tries have rung, and the
 * table's time is less than `expireBeforeMinutes` away.
 *
 * A table asked for inside that window (tonight at 8, asked at 7) still gets
 * its two immediate tries: without them a short-notice request would end
 * before the place was rung twice. The table's own time bounds those
 * (beforeTable in reservation-call-outcome.ts).
 */
export function pastExpiryLine(
  t: { state: string; attempts_state: string; call_attempts: number; reserved_at: string },
  expireBeforeMinutes: number,
  now: Date = new Date(),
): boolean {
  if (t.state !== "pending" || t.attempts_state !== "scheduled") return false;
  if (t.call_attempts < IMMEDIATE_TRIES) return false;
  const table = Date.parse(t.reserved_at);
  if (!Number.isFinite(table)) return false;
  return table - expireBeforeMinutes * 60_000 < now.getTime();
}

/**
 * May a try set for `at` be parked, after `attemptsDone` tries have rung?
 * Never at or after the table's time (MESITA-3958). From try 3 on, only
 * before the expiry line, `expireBeforeMinutes` before the table: the sweep
 * would end the ticket at that line anyway, so a try parked past it never
 * rings and the guest reads Pending for nothing (MESITA-5640). A try exactly
 * on the line counts as late: the sweep that would wake it ends it first.
 * Try 2 is bound by the table's time alone, as in pastExpiryLine.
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
  if (attemptsDone < IMMEDIATE_TRIES) return true;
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
  if (t.call_attempts < IMMEDIATE_TRIES) return false;
  const at = t.next_attempt_at ? Date.parse(t.next_attempt_at) : NaN;
  if (!Number.isFinite(at)) return false;
  return !tryInTime(new Date(at), t.reserved_at, t.call_attempts, expireBeforeMinutes);
}

export type FirstCallPlan =
  | { kind: "now"; reason: string }
  | { kind: "wait"; at: Date; reason: string }
  | { kind: "too_late"; reason: string };

/**
 * When the first booking call rings. Always now (MESITA-5009; the protocol's
 * try 1). `wait` and `too_late` stay on the type because the call legs still
 * handle them; this function does not return them.
 */
export function firstCallPlan(
  _hours: unknown,
  _zone: string | null,
  _reservedAt: Date | null,
  _now: Date = new Date(),
): FirstCallPlan {
  return { kind: "now", reason: "calling now" };
}

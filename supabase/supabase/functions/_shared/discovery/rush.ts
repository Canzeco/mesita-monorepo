// Rush now: Discovery's Timing score of a place, read from its stored weekly
// hours and its Visiting hours shares on the place's own clock. The zone, the
// wall clock and the open/closed check it reads are core/local-time.ts.
// (Moved here from core/local-time.ts, MESITA-7952.)

import { DAY_KEYS, isOpenAt, toMinutes, wallParts, type WeeklyHours, zoneOr } from "../core/local-time.ts";

// ─── Rush now (Timing; MESITA-5250, MESITA-5364, MESITA-5421) ───────────────
//
// Designed with Pato, 2026-12-02 (MESITA-5421). Rush now is the average of
// five periods read from THIS hour on the place's own clock, each worth 1/5:
//
//   p0  now             open this minute: the Rush of this hour; closed: 0
//   p1  +1              the Rush of the next hour
//   p2  +2 … +17        the average Rush of the next 16 hours
//   p3  +18 … +98       of the next 81
//   p4  +99 … +354      of the next 256, cycling past the end of the week
//
// Rush is read with an average hour of the week as 1 (the table's units ÷
// RUSH_NORMAL). p0 is the card's own Open or Closed (isOpenAt, to the
// minute), so the ranking and the card never disagree; when open it reads the
// Rush of this hour, the same reading as p1 (MESITA-6217; a flat 2 before).
// The lane's Timing
// exponent is applied afterwards (pipeline-signals-score.ts timingMultiplier),
// never per hour.
//
// Null when the place has no open hour. The SQL twin is
// public.discovery_availability, with the period lengths in
// public.discovery_timing_periods(); the parity fixtures and
// timing-weights.test.ts pin them together.

/**
 * Hours in each period after this hour, p1 … p4: the fourth powers 1⁴ … 4⁴
 * (Pato 2026-12-06, MESITA-6217: "only p0 to p4, but use **4 instead"; the
 * cubes 1³ … 5³ before). p0 is this hour. Twins: public.discovery_timing_periods() and the admin's catalog.ts
 * TIMING_PERIOD_HOURS.
 */
export const TIMING_PERIOD_HOURS: readonly number[] = [1, 16, 81, 256];


/** Rush (MESITA-5364, Pato 2026-12-01: "all places have … units of Rush per
 *  week … if there is no data, each place has evenly 10 rush units … build
 *  the Rush Table using 1680 Rush Units. one per hour"): the week's budget
 *  (168 hours × 10) and a normal hour. */
const RUSH_WEEK = 1680;
const RUSH_NORMAL = 10;

/** Hours per Visiting hours block: 1, so 24 a day (MESITA-5364; 3-hour
 *  blocks before). The one place the block size lives (visiting-hours.ts and
 *  the SQL twin follow it). */
export const VISITS_BLOCK_HOURS = 1;

/**
 * The open hours of the week: `open[day][h]` is true when the stored hours
 * have ANY open minute in hour h of that CALENDAR day (an overnight range's
 * after-midnight part is the next day). SQL twin: discovery_visit_weights.
 */
function openHourGrid(week: WeeklyHours): Record<string, boolean[]> {
  const grid: Record<string, boolean[]> = {};
  for (const d of DAY_KEYS) grid[d] = new Array(24).fill(false);
  const mark = (day: string, from: number, to: number) => {
    for (let h = Math.floor(from / 60); h * 60 < to && h < 24; h++) grid[day][h] = true;
  };
  DAY_KEYS.forEach((d, i) => {
    for (const r of week[d] ?? []) {
      const o = toMinutes(r?.open);
      const c = toMinutes(r?.close);
      if (o === null || c === null) continue;
      if (o < c) mark(d, o, c);
      else {
        mark(d, o, 1440);
        mark(DAY_KEYS[(i + 1) % 7], 0, c);
      }
    }
  });
  return grid;
}

/**
 * The Rush table (MESITA-5364, MESITA-5371): units per hour of each calendar
 * day (24 a day). All RUSH_WEEK units land on the hours the place is open
 * (Pato, 2026-12-01: "move closed hours units to open hours"): the Visiting
 * hours shares at open hours, rescaled to RUSH_WEEK; closed hours 0. With no
 * usable table, or one that gives the open hours nothing, RUSH_WEEK is split
 * evenly over the open hours (24/7 reads RUSH_NORMAL everywhere). Null when
 * the place has no open hour.
 */
export function rushUnits(week: WeeklyHours, visits: unknown): Record<string, number[]> | null {
  const grid = openHourGrid(week);
  let openCount = 0;
  for (const d of DAY_KEYS) for (const o of grid[d]) if (o) openCount++;
  if (openCount === 0) return null;
  let rows: Record<string, number[]> | null = null;
  const share = visits && typeof visits === "object" ? (visits as { share?: unknown }).share : null;
  if (share && typeof share === "object") {
    rows = {};
    for (const d of DAY_KEYS) {
      const row = (share as Record<string, unknown>)[d];
      if (!Array.isArray(row) || row.length !== 24 / VISITS_BLOCK_HOURS) { rows = null; break; }
      rows[d] = row.map((v, h) => (grid[d][h] && typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0));
    }
  }
  let sum = 0;
  if (rows) for (const d of DAY_KEYS) for (const v of rows[d]) sum += v;
  const out: Record<string, number[]> = {};
  for (const d of DAY_KEYS) {
    out[d] = grid[d].map((open, h) =>
      !open ? 0 : rows && sum > 0 ? (rows[d][h] / sum) * RUSH_WEEK : RUSH_WEEK / openCount
    );
  }
  return out;
}

export function availability(
  hours: unknown,
  zone: string | null,
  at: Date = new Date(),
  visits: unknown = null,
): number | null {
  if (!hours || typeof hours !== "object") return null;
  const rush = rushUnits(hours as WeeklyHours, visits);
  if (!rush) return null;
  const now = wallParts(at, zoneOr(zone));
  const day = DAY_KEYS.indexOf(now.weekday as (typeof DAY_KEYS)[number]);
  const from = (day < 0 ? 0 : day) * 24 + now.hour;
  const rushAt = (ahead: number) => {
    const h = (from + ahead) % 168;
    return (rush[DAY_KEYS[Math.floor(h / 24)]]?.[h % 24] ?? 0) / RUSH_NORMAL;
  };
  let sum = isOpenAt(hours, now.weekday, now.hour * 60 + now.minute) === true ? rushAt(0) : 0;
  let ahead = 1;
  for (const span of TIMING_PERIOD_HOURS) {
    let part = 0;
    for (let j = 0; j < span; j++) part += rushAt(ahead + j);
    sum += part / span;
    ahead += span;
  }
  return sum / (1 + TIMING_PERIOD_HOURS.length);
}

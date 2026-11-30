// Peak (MESITA-5287): is this the place's busy time?
//
// Pato, 2026-11-30: "Even if the place is open, I feel that it doesn't make
// sense to recommend the place at certain hours, for example, tacos in the
// noon is just weird … my point is to actually boost/penalize if it's not a
// peak hour."
//
// x, 0–1, on the place's own clock, from the first source it has:
//   1. Foursquare's busiest hours (`peak_hours`, the profiles view's copy of
//      foursquare_details.hours_popular: [{day 1=Mon…7=Sun, open "HHMM",
//      close "HHMM" or "+HHMM" = the next day}]). Inside a window x = 1; it
//      falls linearly to 0 over the hour before a window opens and the hour
//      after it closes (PEAK_RAMP_MIN).
//   2. Else its families: some are time-bound, each with a FIXED 24-hour
//      table (1 the right hour, ½ the edge, 0 the wrong hour); x is the best
//      of the place's time-bound families. Tacos at noon is 0.
//   3. Else null: unknown, and Peak reads x = ½ (pipeline-signals.ts).
// Peak = (0.5 + 0.5·x) ^ the lane's Peak exponent.
//
// The SQL twin is public.discovery_peak (migration
// 20261130230000_peak_factor.sql), with the same rules and table. Both are
// asserted on PEAK_FIXTURES (peak-hours.fixtures.ts): a change here is a
// change there.

import { localClock } from "./local-time.ts";

/** How long the slope is on each side of a busy window, in minutes. */
export const PEAK_RAMP_MIN = 60;

const F = 1;
const H = 0.5;

/** The family fallback: hour-by-hour fit, 00:00 … 23:00, local clock. */
export const PEAK_FAMILY_PROFILES: Readonly<Record<string, readonly number[]>> = {
  //          0  1  2  3  4  5  6  7  8  9 10 11 12 13 14 15 16 17 18 19 20 21 22 23
  breakfast: [0, 0, 0, 0, 0, 0, H, F, F, F, F, F, H, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  brunch: [0, 0, 0, 0, 0, 0, 0, 0, H, F, F, F, F, F, H, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  coffee: [0, 0, 0, 0, 0, 0, H, F, F, F, F, F, F, F, F, F, F, F, F, H, H, 0, 0, 0],
  dinner: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, H, F, F, F, F, H],
  // Night tacos (al pastor) and morning tacos (de guisado); never at noon.
  tacos: [F, F, H, 0, 0, 0, 0, H, H, H, H, 0, 0, 0, 0, 0, 0, 0, H, F, F, F, F, F],
  drinks: [F, F, H, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, H, H, H, H, H, F, F, F, F, F, F],
  night_out: [F, F, F, F, H, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, H, F, F],
};

const WEEK_MIN = 7 * 1440;
const WEEKDAY_INDEX: Record<string, number> = {
  monday: 0, tuesday: 1, wednesday: 2, thursday: 3, friday: 4, saturday: 5, sunday: 6,
};

/** "HHMM" or "+HHMM" → minutes from that day's 00:00 (+ a day). */
function windowMinutes(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const m = raw.trim().match(/^(\+)?(\d{2})(\d{2})$/);
  if (!m) return null;
  const h = Number(m[2]);
  const min = Number(m[3]);
  if (h > 24 || min > 59) return null;
  return (m[1] ? 1440 : 0) + h * 60 + min;
}

/** Busy windows as [start, end) minutes of the week from Monday 00:00. */
export function peakWindows(raw: unknown): Array<[number, number]> {
  if (!Array.isArray(raw)) return [];
  const out: Array<[number, number]> = [];
  for (const w of raw) {
    if (!w || typeof w !== "object") continue;
    const o = w as Record<string, unknown>;
    const day = typeof o.day === "number" ? o.day : Number(o.day);
    if (!Number.isInteger(day) || day < 1 || day > 7) continue;
    const open = windowMinutes(o.open);
    let close = windowMinutes(o.close);
    if (open === null || close === null) continue;
    if (close <= open) close += 1440;
    const base = (day - 1) * 1440;
    out.push([base + open, base + close]);
  }
  return out;
}

/** x from busy windows at a minute of the week; null with no windows. */
export function peakFromWindows(windows: ReadonlyArray<[number, number]>, weekMinute: number): number | null {
  if (windows.length === 0) return null;
  let best = 0;
  for (const [s, e] of windows) {
    for (const t of [weekMinute - WEEK_MIN, weekMinute, weekMinute + WEEK_MIN]) {
      const d = t < s ? s - t : t >= e ? t - e : 0;
      best = Math.max(best, Math.max(0, 1 - d / PEAK_RAMP_MIN));
    }
  }
  return best;
}

/** x from the family table at a local hour; null with no time-bound family. */
export function peakFromFamilies(families: readonly string[] | null | undefined, hour: number): number | null {
  if (!Array.isArray(families) || !Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  let best: number | null = null;
  for (const f of families) {
    const row = PEAK_FAMILY_PROFILES[f];
    if (row) best = Math.max(best ?? 0, row[hour]);
  }
  return best;
}

/** x now, on the place's own clock: Foursquare's windows, else the
 *  families', else null. */
export function peakFit(
  peakHours: unknown,
  families: readonly string[] | null | undefined,
  zone: string,
  at: Date = new Date(),
): number | null {
  const clock = localClock(zone, at);
  if (!clock) return null;
  const day = WEEKDAY_INDEX[clock.weekday];
  const windows = peakWindows(peakHours);
  if (windows.length > 0 && day !== undefined) {
    return peakFromWindows(windows, day * 1440 + clock.minutes);
  }
  return peakFromFamilies(families, clock.hour);
}

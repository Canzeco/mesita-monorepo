// Twin of render/src/hours.ts (weeklyHoursFromPeriods, closesAtFromPeriods), pinned by render-twins.test.ts.
import { DAY_KEYS, type HourRange } from "../core/local-time.ts";

export type GooglePeriod = {
  open?: { day?: number; hour?: number; minute?: number };
  close?: { day?: number; hour?: number; minute?: number };
};

// Sunday-first day keys and the range shape are local-time's (one home); this
// keeps the stricter day-keyed view of local-time's WeeklyHours.
type DayKey = typeof DAY_KEYS[number];
export type WeeklyHours = Partial<Record<DayKey, HourRange[]>>;

export function weeklyHoursFromPeriods(periods: GooglePeriod[] | undefined): WeeklyHours | null {
  if (!periods || periods.length === 0) return null;
  const out: WeeklyHours = {};
  if (
    periods.length === 1 && periods[0].open && !periods[0].close &&
    (periods[0].open.hour ?? 0) === 0 && (periods[0].open.minute ?? 0) === 0
  ) {
    for (const day of DAY_KEYS) out[day] = [{ open: "00:00", close: "23:59" }];
    return out;
  }
  for (const p of periods) {
    const oDay = p.open?.day;
    if (typeof oDay !== "number" || oDay < 0 || oDay > 6) continue;
    const openStr = hhmm(p.open?.hour, p.open?.minute);
    if (!openStr) continue;
    if (!p.close) {
      pushRange(out, DAY_KEYS[oDay], openStr, "23:59");
      continue;
    }
    const cDay = p.close.day;
    const closeStr = hhmm(p.close.hour, p.close.minute);
    if (typeof cDay !== "number" || !closeStr) continue;
    pushRange(out, DAY_KEYS[oDay], openStr, closeStr);
  }
  return Object.keys(out).length > 0 ? out : null;
}

function hhmm(hour: number | undefined, minute: number | undefined): string | null {
  if (typeof hour !== "number" || hour < 0 || hour > 23) return null;
  const m = typeof minute === "number" && minute >= 0 && minute <= 59 ? minute : 0;
  return `${String(hour).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function pushRange(hours: WeeklyHours, day: DayKey, open: string, close: string): void {
  (hours[day] ??= []).push({ open, close });
}

/** The time today's last opening period closes, read in the place's own zone.
 *  Periods carry 24-hour times, so there is no a.m./p.m. to lose and no
 *  weekday line to pick. No period opens today, or none closes: null. */
export function closesAtFromPeriods(
  periods: GooglePeriod[] | undefined,
  timeZone: string | null | undefined,
  now: Date = new Date(),
): string | null {
  if (!periods || periods.length === 0 || !timeZone) return null;
  let today: number;
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(now).toLowerCase();
    today = DAY_KEYS.indexOf(name as DayKey);
  } catch {
    return null;
  }
  if (today < 0) return null;
  let closesAt: string | null = null;
  let latestOpen = "";
  for (const period of periods) {
    if (period.open?.day !== today || !period.close) continue;
    const open = hhmm(period.open.hour, period.open.minute);
    const close = hhmm(period.close.hour, period.close.minute);
    if (!open || !close || open < latestOpen) continue;
    latestOpen = open;
    closesAt = close;
  }
  return closesAt;
}

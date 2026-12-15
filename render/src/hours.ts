// Twin of supabase _shared/enrich/enrich-google-hours.ts, pinned by twins.test.ts.
// Google's opening periods, in the shape the profile door stores.

export type GooglePeriod = {
  open?: { day?: number; hour?: number; minute?: number };
  close?: { day?: number; hour?: number; minute?: number };
};

type DayKey =
  | "sunday"
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday";

const DAY_KEYS: DayKey[] = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

type WeeklyHours = Partial<Record<DayKey, { open: string; close: string }[]>>;

/** Google's periods as the profile's weekly hours. One period that opens at
 *  midnight and never closes is open all week; no usable period is null. */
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
  for (const period of periods) {
    const openDay = period.open?.day;
    if (typeof openDay !== "number" || openDay < 0 || openDay > 6) continue;
    const open = hhmm(period.open?.hour, period.open?.minute);
    if (!open) continue;
    if (!period.close) {
      push(out, DAY_KEYS[openDay], open, "23:59");
      continue;
    }
    const close = hhmm(period.close.hour, period.close.minute);
    if (typeof period.close.day !== "number" || !close) continue;
    push(out, DAY_KEYS[openDay], open, close);
  }
  return Object.keys(out).length > 0 ? out : null;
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

function hhmm(hour: number | undefined, minute: number | undefined): string | null {
  if (typeof hour !== "number" || hour < 0 || hour > 23) return null;
  const m = typeof minute === "number" && minute >= 0 && minute <= 59 ? minute : 0;
  return `${String(hour).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function push(hours: WeeklyHours, day: DayKey, open: string, close: string): void {
  (hours[day] ??= []).push({ open, close });
}

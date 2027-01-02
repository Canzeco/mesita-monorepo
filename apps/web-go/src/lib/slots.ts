import { isSlotPast, pad, placeDateIso, placeDateParts, slotMinutes, WEEK_KEYS } from "@mesita/place-profile/lib/place-time";

// The days and times Go offers for a table: the phone app's rules
// (apps/mobile features/reservations/slots.ts). The server refuses any other
// (_shared/reservations/reservation-hours.ts).

const STEP = 30;
/** The last table, before closing. */
const LAST_TABLE = 60;
/** No table before 06:00, whatever the hours say. */
const EARLIEST = 6 * 60;
/** A place whose hours nobody knows: dinner. */
const DINNER = [18 * 60, 23 * 60] as const;

export type WeeklyHours = Record<string, Array<{ open?: unknown; close?: unknown }> | undefined>;
export type BookingDay = { iso: string; times: string[] };

function minutes(v: unknown): number | null {
  const m = typeof v === "string" ? /^(\d{1,2}):([0-5]\d)/.exec(v.trim()) : null;
  const total = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  return total >= 0 && total <= 1440 ? total : null;
}

/** The day's first and last tables, one pair a shift. */
function shifts(iso: string, hours: WeeklyHours): Array<readonly [number, number]> {
  const day = hours[WEEK_KEYS[placeDateParts(iso).weekday]];
  return (Array.isArray(day) ? day : []).flatMap((range) => {
    const open = minutes(range?.open);
    const close = minutes(range?.close);
    if (open === null || close === null) return [];
    const allDay = open === close || (open === 0 && close === 1440);
    return [[open, allDay ? 1439 : Math.min(1439, (close > open ? close : close + 1440) - LAST_TABLE)] as const];
  });
}

/** Today to one month ahead, on the place's clock; a closed day has no times. */
export function bookingDays(hours: WeeklyHours | null, tz: string | null, at = Date.now()): BookingDay[] {
  const known = hours && WEEK_KEYS.some((day) => Array.isArray(hours[day]) && hours[day].length > 0) ? hours : null;
  const last = monthAhead(placeDateIso(0, tz, at));
  const days: BookingDay[] = [];
  for (let i = 0; i <= 31; i++) {
    const iso = placeDateIso(i, tz, at);
    if (iso > last) break;
    const slots = new Set<number>();
    for (const [from, to] of known ? shifts(iso, known) : [DINNER]) {
      for (let m = from; m <= to; m += STEP) if (m >= EARLIEST) slots.add(m);
    }
    const times = [...slots].sort((a, b) => a - b).map((m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
    days.push({ iso, times: times.filter((time) => !isSlotPast(iso, time, tz, at)) });
  }
  return days;
}

function monthAhead(today: string): string {
  const [year, month, day] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

/** "20:00" on the twelve-hour clock: "8:00 pm", in both languages. */
export function clock(time: string): string {
  const total = slotMinutes(time);
  const hour = Math.floor(total / 60) % 24;
  return `${hour % 12 || 12}:${pad(total % 60)} ${hour < 12 ? "am" : "pm"}`;
}

const part = (iso: string, language: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString(language, { ...options, timeZone: "UTC" });

/** "Friday 9 January", "viernes 9 de enero". */
export function dayLine(iso: string, language: string): string {
  const month = part(iso, language, { month: "long" });
  return `${part(iso, language, { weekday: "long" })} ${placeDateParts(iso).day} ${language === "en" ? "" : "de "}${month}`;
}

/** "Fri", "9 Jan": a day's button. */
export function dayChip(iso: string, language: string): { weekday: string; day: string } {
  return { weekday: part(iso, language, { weekday: "short" }), day: `${placeDateParts(iso).day} ${part(iso, language, { month: "short" })}` };
}

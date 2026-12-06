// THE RESERVE BOX'S HOURS (MESITA-4159; MESITA-4176, Pato: "for
// reservations actually scroll across all the opening hours for the next 24
// hours"). Every half hour from 30 minutes from now to 24 hours from now, on
// the place's own clock, while the place is open: the last table an hour
// before closing, as on the Reserve page, and yesterday's shift past
// midnight counts (open until 3 AM offers 01:30). Times to ask for, not free
// tables: the agent still phones the place.

import type { PlaceDetail } from "../place-detail";
import { OPEN_24_HOURS } from "../place-to-detail-helpers";
import { placeOffsetMinutes } from "./place-time";

/** A place with no hours: the Reserve page's dinner window, these only. */
const NO_HOURS_TIMES = ["19:30", "20:00", "20:30", "21:00"];
/** The last table, before closing (the Reserve page's rule). */
const LAST_TABLE_MINUTES = 60;
/** The soonest time offered, from now. */
const LEAD_MINUTES = 30;
/** How far ahead the box looks (MESITA-4176). */
const WINDOW_MINUTES = 24 * 60;
/** CLOSED FOR A WHILE STILL SHOWS RED (Pato, 2026-11-17, MESITA-4222:
 *  "reserve must be on that ... beautiful red switching thing"): with nothing
 *  open in the next 24 hours, look up to a week ahead and show the 24 hours
 *  from the next open time, by weekday ("Sat 12:30"). */
const FAR_MINUTES = 7 * 24 * 60;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** The Reserve page's slot step. */
const STEP_MINUTES = 30;
/** No table before 06:00 (MESITA-4185, Pato: "from 0 am to 6 am just don't
 *  enable reservations nowhere"): a place open until 3 AM never shows 02:00.
 *  The server refuses the same (_shared/reservations/reservation-hours.ts). */
const EARLIEST_MINUTE = 6 * 60;
const DAY_KEYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export type ReserveTime = { day: string; time: string };

/** Minutes into the day; hours 0-23, and 24:00 only when `asClose`. */
function minutes(hhmm: string, asClose = false): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min >= 60) return null;
  if (h === 24) return asClose && min === 0 ? 1440 : null;
  return h < 24 ? h * 60 + min : null;
}

/** Each weekday's open shifts in minutes, from the screen's hours table
 *  ("12:00–23:00", comma-joined, or "Closed"); null when nothing parses
 *  (unknown hours read as unknown, never as closed all week). */
function weekly(table: PlaceDetail["hours_table"]): Map<string, Array<[number, number]>> | null {
  const out = new Map<string, Array<[number, number]>>();
  let found = false;
  for (const row of table ?? []) {
    const key = String(row?.day ?? "").toLowerCase();
    if (!DAY_KEYS.includes(key)) continue;
    const shifts: Array<[number, number]> = [];
    // A recognised day marked Closed is known: a week with no open shifts
    // returns no times, never the no-hours dinner defaults (MESITA-6167).
    if (/^\s*closed\s*$/i.test(String(row?.range ?? ""))) found = true;
    for (const part of String(row?.range ?? "").split(",")) {
      if (part.trim() === OPEN_24_HOURS) {
        shifts.push([0, 1440]);
        found = true;
        continue;
      }
      const m = /^\s*(\d{1,2}:\d{2})\s*[–—-]\s*(\d{1,2}:\d{2})\s*$/.exec(part);
      if (!m) continue;
      const o = minutes(m[1]);
      const c = minutes(m[2], true);
      if (o == null || c == null) continue;
      shifts.push([o, c > o ? c : c + 1440]);
      found = true;
    }
    out.set(key, shifts);
  }
  if (!found) return null;
  // A shift ending at midnight (23:59 or 24:00) runs on into the next day's
  // shift that starts at 00:00: one stretch, not two.
  for (let i = 0; i < 7; i++) {
    const shifts = out.get(DAY_KEYS[i]);
    const next = out.get(DAY_KEYS[(i + 1) % 7]);
    if (!shifts || !next) continue;
    const from = next.find(([o]) => o === 0);
    if (!from) continue;
    for (const sh of shifts) if (sh[1] >= 1439 && sh[1] <= 1440) sh[1] = 1440 + from[1];
  }
  return out;
}

/** Every open half hour in the next 24 hours, soonest first, from `now`. */
export function reserveTimes(place: Pick<PlaceDetail, "hours_table" | "timezone">, now: number = Date.now()): ReserveTime[] {
  const hours = weekly(place.hours_table);
  // The place's wall clock now: its day of the week and minute of the day.
  const offsetNow = placeOffsetMinutes(place.timezone, now);
  const local = new Date(now + offsetNow * 60_000);
  const today = local.getUTCDay();
  const nowMin = local.getUTCHours() * 60 + local.getUTCMinutes();
  const noHours = new Set(NO_HOURS_TIMES.map((t) => minutes(t)!));
  // Is the place taking a table at minute `mm` of the day `d` days from now?
  const open = (d: number, mm: number): boolean => {
    if (!hours) return noHours.has(mm);
    const seat = (shifts: Array<[number, number]> | undefined, at: number) =>
      (shifts ?? []).some(([o, c]) => at >= o && at <= c - LAST_TABLE_MINUTES);
    // That day's shifts, or the day before's running past midnight.
    return seat(hours.get(DAY_KEYS[(today + d) % 7]), mm) || seat(hours.get(DAY_KEYS[(today + d + 6) % 7]), mm + 1440);
  };
  const out: ReserveTime[] = [];
  const first = Math.ceil((nowMin + LEAD_MINUTES) / STEP_MINUTES) * STEP_MINUTES;
  // The next 24 hours; if they hold nothing, the 24 hours from the next open
  // time within a week (MESITA-4222).
  let end = nowMin + WINDOW_MINUTES;
  for (let m = first; m <= end || (out.length === 0 && m <= nowMin + FAR_MINUTES); m += STEP_MINUTES) {
    // The offset at the slot's own instant, not at now (a DST change inside
    // the week moves the wall clock).
    const wall = m + placeOffsetMinutes(place.timezone, now + (m - nowMin) * 60_000) - offsetNow;
    const d = Math.floor(wall / 1440);
    const mm = ((wall % 1440) + 1440) % 1440;
    if (mm < EARLIEST_MINUTE || !open(d, mm)) continue;
    if (out.length === 0 && m > end) end = m + WINDOW_MINUTES;
    out.push({
      day: d === 0 ? "Today" : d === 1 ? "Tomorrow" : WEEKDAY[(today + d) % 7],
      time: `${String(Math.floor(mm / 60)).padStart(2, "0")}:${String(mm % 60).padStart(2, "0")}`,
    });
  }
  return out;
}

// Local-time helpers: the place's ZONE, its LOCAL wall clock, the place-local
// hour, and the WeeklyHours shape stored on `places.hours`.
//
// The Edge runtime clock is UTC. Deriving a daypart or an "is it open" signal
// from UTC is wrong for our users: at 5am in Mexico (UTC−6) `getUTCHours()`
// reads ~11am and a surface pitches brunch. Below it, the open/closed signal
// over stored weekly hours ("demote, don't hide" ranking and the reservation
// retry).
//
// ONE ZONE PER PLACE (MESITA-3626): `place_profiles.timezone` — the IANA zone
// Create/Enrich stamps from Google's Time Zone API — is the place's clock for
// every reservation decision: the slot the guest picks, the date and hour the
// agents say, when a call may ring, and the day the per-place call meter
// counts. `placeZone` reads it; a row without a usable stamp falls back to
// the old longitude guess (`mexicoZone`), and a row with neither to
// America/Mexico_City. Intl carries the offsets, DST-free Mexican zones
// (Cancún −5, Hermosillo −7) and Tijuana's DST alike.

// Weekly hours shape stored on `places.hours` (JSONB), normalised from Google
// regularOpeningHours (migrations 0008 + 20252120001). Lowercase English day
// keys; multiple ranges per day cover same-day split shifts (lunch + dinner);
// an overnight shift is a single range on the opening day where `close <= open`
// means the close lands the next day; closed days omit the key.
export type HourRange = { open: string; close: string };
export type WeeklyHours = Record<string, HourRange[]>;

/** The zone of last resort: most of Mexico, and the market. */
export const DEFAULT_ZONE = "America/Mexico_City";

// Coarse Mexico-centric timezone by longitude — the FALLBACK when a place has
// no stamped zone (and the backfill's source for old rows, MESITA-3626).
export function mexicoZone(lng: number | null): string {
  if (lng === null) return DEFAULT_ZONE;
  if (lng <= -110) return "America/Tijuana"; // Baja California / far NW (Pacific)
  if (lng >= -89) return "America/Cancun"; // Quintana Roo (UTC−5, no DST)
  return DEFAULT_ZONE; // Central — Monterrey, CDMX, most of Mexico
}

const zoneOk = new Map<string, boolean>();

/** True when `v` is an IANA zone this runtime knows. */
export function isZone(v: unknown): v is string {
  if (typeof v !== "string" || v.trim() === "") return false;
  const z = v.trim();
  let ok = zoneOk.get(z);
  if (ok === undefined) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: z });
      ok = true;
    } catch {
      ok = false;
    }
    zoneOk.set(z, ok);
  }
  return ok;
}

/** A usable zone: `zone` when Intl knows it, else America/Mexico_City. */
export function zoneOr(zone: string | null | undefined): string {
  return isZone(zone) ? zone.trim() : DEFAULT_ZONE;
}

/** THE place's zone: its stamped `timezone`, else the longitude guess. */
export function placeZone(
  place: { timezone?: unknown; lng?: unknown } | null | undefined,
): string {
  if (isZone(place?.timezone)) return (place!.timezone as string).trim();
  return mexicoZone(typeof place?.lng === "number" ? place.lng : null);
}

/** The place_profiles columns `placeZone` reads. */
export const PLACE_ZONE_COLUMNS = "timezone, lng";

/** Wall-clock parts of `at` in `zone` (24h; "24" at midnight folded to 0). */
function wallParts(at: Date, zone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zoneOr(zone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    weekday: get("weekday").toLowerCase(),
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
    second: Number(get("second")),
  };
}

/** Minutes `zone` is ahead of UTC at `at` (Mexico City −360, Cancún −300). */
export function zoneOffsetMinutes(zone: string, at: Date): number {
  const p = wallParts(at, zone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const whole = at.getTime() - (((at.getTime() % 1000) + 1000) % 1000);
  return Math.round((asUtc - whole) / 60_000);
}

/** "YYYY-MM-DD" — the calendar day `at` falls on in `zone`. */
export function zoneDay(at: Date, zone: string): string {
  const p = wallParts(at, zone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** "HH:mm" (24h) — the wall-clock time of `at` in `zone`. */
export function zoneTime(at: Date, zone: string): string {
  const p = wallParts(at, zone);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/**
 * The instant a place-local "YYYY-MM-DD" + "HH:mm" names in `zone`, or null
 * when the pair doesn't parse. Two passes, so a zone with DST (Tijuana) gets
 * the offset in force at that wall time, not at "now".
 */
export function zonedInstant(date: string, time: string, zone: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(wall)) return null;
  const z = zoneOr(zone);
  const guess = wall - zoneOffsetMinutes(z, new Date(wall)) * 60_000;
  return new Date(wall - zoneOffsetMinutes(z, new Date(guess)) * 60_000);
}

/** The first instant of the calendar month `at` falls in, in `zone`. */
export function zoneMonthStart(at: Date, zone: string): Date {
  const day = zoneDay(at, zone);
  return zonedInstant(`${day.slice(0, 8)}01`, "00:00", zone) ?? at;
}

// The place's LOCAL wall clock at `at`. Returns null on a bad zone so callers
// keep a neutral default.
export function localClock(
  zone: string | null,
  at: Date = new Date(),
): { weekday: string; hour: number; minutes: number } | null {
  try {
    const p = wallParts(at, zoneOr(zone));
    if (!p.weekday || !Number.isFinite(p.hour)) return null;
    return { weekday: p.weekday, hour: p.hour, minutes: p.hour * 60 + p.minute };
  } catch {
    // Bad zone → let the caller fall back to a neutral default; never throw.
    return null;
  }
}

// Place-local hour (0–23) at a GIVEN instant, for the reservation schedulers.
//
// It answers "what hour would this candidate call land on for the place", and
// its fallback is the UTC hour: a quiet-hours guard that silently read midday
// on a bad zone would authorise a 3 a.m. call, so it degrades to a real (if
// wrong-offset) hour instead of a convenient one.
export function placeLocalHour(at: Date, zone: string | null): number {
  try {
    const h = wallParts(at, zoneOr(zone)).hour;
    return Number.isFinite(h) ? h : at.getUTCHours();
  } catch {
    return at.getUTCHours();
  }
}

// ─── Open or closed ─────────────────────────────────────────────────

/**
 * The day keys of a `WeeklyHours` blob, Sunday-first so the index lines up
 * with `Date.getDay()` and with the weekday `localClock` reports. Exported
 * because reservation-retry.ts walks the same week to find the next opening.
 */
export const DAY_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

/**
 * Minutes past midnight from a `"HH:mm"` range bound, or null when the string
 * is not one. `24:00` is allowed on purpose — it is how a day-ending close is
 * stored — so the hour bound is `> 24`, not `> 23`.
 */
export function toMinutes(hhmm: unknown): number | null {
  if (typeof hhmm !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h > 24 || min > 59) return null;
  return h * 60 + min;
}

// Pure open/closed check at a given local weekday + minute-of-day (read the
// clock with localClock), so the overnight logic is testable without a
// wall clock. `weekday` is a lowercase English day key; `nowMin` is 0–1439.
//   true  — a range covers nowMin (incl. overnight spillover from yesterday)
//   false — hours exist but nothing is open at that minute
//   null  — no usable hours data (caller treats as neutral, never penalised)
export function isOpenAt(
  hours: unknown,
  weekday: string,
  nowMin: number,
): boolean | null {
  if (!hours || typeof hours !== "object") return null;
  const week = hours as WeeklyHours;
  // "Has usable data" = at least one day carries a real range. All-empty (or
  // absent) → null so the place stays neutral rather than looking closed.
  if (!DAY_KEYS.some((k) => Array.isArray(week[k]) && week[k].length > 0)) {
    return null;
  }
  const todayIdx = DAY_KEYS.indexOf(weekday as (typeof DAY_KEYS)[number]);
  if (todayIdx < 0) return null;
  const today = DAY_KEYS[todayIdx];
  const yesterday = DAY_KEYS[(todayIdx + 6) % 7];

  // Today's ranges: same-day (open < close) covers [open, close); overnight
  // (close <= open) is open from `open` through the end of the day.
  for (const r of week[today] ?? []) {
    const o = toMinutes(r?.open);
    const c = toMinutes(r?.close);
    if (o === null || c === null) continue;
    if (o < c) {
      if (nowMin >= o && nowMin < c) return true;
    } else if (nowMin >= o) {
      return true;
    }
  }
  // Yesterday's overnight shift spills into today's [midnight, close).
  for (const r of week[yesterday] ?? []) {
    const o = toMinutes(r?.open);
    const c = toMinutes(r?.close);
    if (o === null || c === null) continue;
    if (c <= o && nowMin < c) return true;
  }
  return false;
}

// ─── Availability (MESITA-5250 Timing) ──────────────────────────────────────
//
// How usable a place is over the next AVAILABILITY_WINDOW_MIN minutes, 0–1.
//
//   1. Read yesterday's, today's and tomorrow's ranges on the place's own
//      clock and turn each into real instants (an overnight range, close <=
//      open, ends the next day). Join ranges that touch, so 18:00–24:00 then
//      00:00–02:00, or a 00:00–00:00 day, is one stretch.
//   2. Each stretch is usable until AVAILABILITY_LAST_SEATING_MIN before it
//      really closes (time to sit down and order), clipped to the window.
//   3. Sooner counts more: weight 2^(−t/60), t = real minutes from now, so
//      each hour counts half the one before. x = the weighted usable time ÷
//      the weighted window, the exact integral, not a minute sum:
//      Σ (2^(−a/60) − 2^(−b/60)) ÷ (1 − 2^(−window/60)).
//
// Null when the place has no usable hours. The SQL twin is
// public.discovery_availability; the parity fixtures pin them together.

export const AVAILABILITY_WINDOW_MIN = 600;
export const AVAILABILITY_LAST_SEATING_MIN = 45;
/** Ranges this close together (a 23:59 close, then 00:00) still join. */
const JOIN_GAP_MS = 60_000;

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The instant `minutes` past local midnight of `date` (1440+ rolls over). */
function instantAt(date: string, minutes: number, zone: string): number | null {
  const day = addDays(date, Math.floor(minutes / 1440));
  const m = ((minutes % 1440) + 1440) % 1440;
  const hhmm = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return zonedInstant(day, hhmm, zone)?.getTime() ?? null;
}

/** Rush (MESITA-5364, Pato 2026-12-01: "all places have … units of Rush per
 *  week … if there is no data, each place has evenly 10 rush units … build
 *  the Rush Table using 1680 Rush Units. one per hour"): the week's budget
 *  (168 hours × 10) and a normal hour. */
export const RUSH_WEEK = 1680;
export const RUSH_NORMAL = 10;

/** Hours per Visiting hours block: 1, so 24 a day (MESITA-5364; 3-hour
 *  blocks before). The one place the block size lives (visiting-hours.ts and
 *  the SQL twin follow it). */
export const VISITS_BLOCK_HOURS = 1;

/**
 * The open hours of the week: `open[day][h]` is true when the stored hours
 * have ANY open minute in hour h of that CALENDAR day (an overnight range's
 * after-midnight part is the next day). SQL twin: discovery_visit_weights.
 */
export function openHourGrid(week: WeeklyHours): Record<string, boolean[]> {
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
  const week = hours as WeeklyHours;
  if (!DAY_KEYS.some((k) => Array.isArray(week[k]) && week[k].length > 0)) return null;
  const z = zoneOr(zone);
  const now = at.getTime();
  const today = zoneDay(at, z);

  const spans: Array<[number, number]> = [];
  for (const k of [-1, 0, 1]) {
    const date = addDays(today, k);
    const [y, m, d] = date.split("-").map(Number);
    const key = DAY_KEYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    for (const r of week[key] ?? []) {
      const o = toMinutes(r?.open);
      const c = toMinutes(r?.close);
      if (o === null || c === null) continue;
      const s = instantAt(date, o, z);
      const e = instantAt(date, o < c ? c : c + 1440, z);
      if (s !== null && e !== null && e > s) spans.push([s, e]);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);

  const windowMin = AVAILABILITY_WINDOW_MIN;
  // Rush (MESITA-5364, MESITA-5371): each usable minute weighs its local
  // hour's Rush units, all RUSH_WEEK of them on the open hours.
  const weights = rushUnits(week, visits);
  const weightAt = (minutesFromNow: number): number => {
    if (!weights) return RUSH_NORMAL;
    const p = wallParts(new Date(now + minutesFromNow * 60_000), z);
    return weights[p.weekday]?.[Math.floor(p.hour / VISITS_BLOCK_HOURS)] ?? RUSH_NORMAL;
  };
  let sum = 0;
  const add = (s: number, e: number) => {
    const a = Math.max(0, (s - now) / 60_000);
    const b = Math.min(windowMin, (e - now) / 60_000 - AVAILABILITY_LAST_SEATING_MIN);
    // Split at local hour boundaries so each piece sits in one block.
    let from = a;
    while (b > from) {
      const t = now + from * 60_000;
      const p = wallParts(new Date(t), z);
      const intoHourMs = p.minute * 60_000 + p.second * 1000 + (((t % 1000) + 1000) % 1000);
      const to = Math.min(b, from + (3_600_000 - intoHourMs) / 60_000);
      const piece = to > from ? to : b;
      sum += weightAt(from) * (Math.pow(2, -from / 60) - Math.pow(2, -piece / 60));
      from = piece;
    }
  };
  let cur: [number, number] | null = null;
  for (const [s, e] of spans) {
    if (cur && s <= cur[1] + JOIN_GAP_MS) {
      cur[1] = Math.max(cur[1], e);
    } else {
      if (cur) add(cur[0], cur[1]);
      cur = [s, e];
    }
  }
  if (cur) add(cur[0], cur[1]);
  // Rush now: RUSH_NORMAL for an evenly busy place open the whole window; no
  // cap above it (a club at its peak reads far more).
  return Math.max(0, sum / (1 - Math.pow(2, -windowMin / 60)));
}

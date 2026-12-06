import type { PlaceDetail } from "./place-detail";
import { WEEK_KEYS } from "./lib/place-time";

// Loose row type — the EF returns the full place projection; helpers read it
// defensively because enrichment leaves many columns empty.
export type Row = Record<string, unknown>;

export function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v : undefined;
}

/** Guest-facing place label — the one Mesita name (`name`, MESITA-2828),
 *  never Google's own label (`google_name` is Search's alias only). */
export function resolvePlaceDisplayName(row: Row): string {
  return str(row.name) ?? "Place";
}

export function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

export function arr<T = unknown>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

export function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

// A candidate containing a digit is a street/building line or an explicit
// numeric value, not a clean label — shared by the address parsers below and
// the price-range fallback check.
function hasDigit(s: string): boolean {
  return /\d/.test(s);
}

// Best-effort neighborhood (colonia) pulled from a Mexican-style formatted
// address — "Street, Colonia, NNNNN City, State" — by grabbing the segment
// immediately before the 5-digit postal code. Any candidate containing a
// digit is rejected, which filters out the street/building lines that
// sometimes sit there ("Av Lázaro Cárdenas 2400-Piso 2"). US-style
// addresses carry no colonia and yield undefined so callers fall back to
// city. Heuristic by design — a clean value or nothing, never garbage.
// Shared so the card (enrich-overview) and the detail page derive the
// same neighborhood.
export function neighborhoodFromAddress(
  address: string | undefined,
): string | undefined {
  if (!address) return undefined;
  const match = address.match(/,\s*([^,]+?),\s*\d{5}\s/);
  const candidate = match?.[1]?.trim();
  if (!candidate || hasDigit(candidate)) return undefined;
  return candidate;
}

const DAY_ORDER = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

/** The hours table's line for an all-day range; reserve-times reads it back. */
export const OPEN_24_HOURS = "Open 24 hours";

const DAY_LABELS = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
} as const satisfies Record<(typeof DAY_ORDER)[number], string>;

// One weekday's shift, as stored in the `hours` jsonb — shared by
// computeOpenState and hoursTable so both read the same shape.
type HourRange = { open?: string; close?: string };

function parseMinutes(t: unknown): number | null {
  if (typeof t !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(t.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || mm >= 60) return null;
  const min = hh * 60 + mm;
  return min >= 0 && min <= 1440 ? min : null;
}

/** A whole day: Google's open-24-hours is stored 00:00–23:59. */
function isAllDay(r: HourRange): boolean {
  const c = parseMinutes(r.close);
  return parseMinutes(r.open) === 0 && (c === 0 || (c != null && c >= 1439));
}

/** Does a shift run to the end of its day (23:59, 24:00 or 00:00)? */
function reachesMidnight(close: number): boolean {
  return close === 0 || close >= 1439;
}

// When an open shift really closes: a shift that runs to midnight followed by
// one that opens at 00:00 is one shift, so the next day's closing counts, as
// far as the chain goes. "" = it never closes. A closing a day or more away
// names its day, as opens_at does. `continues` = the first midnight is no
// closing.
function trueClosing(
  h: Record<string, unknown>,
  dayIdx: number,
  nowMin: number,
  shift: HourRange,
): { continues: boolean; at: string } {
  let cur = shift;
  let days = 0;
  for (;;) {
    const c = parseMinutes(cur.close) ?? 0;
    if (!reachesMidnight(c)) break;
    const next = arr<HourRange>(h[WEEK_KEYS[(dayIdx + days + 1) % 7]]).find(
      (r) => parseMinutes(r.open) === 0 && parseMinutes(r.close) != null,
    );
    if (!next) break;
    days += 1;
    if (days >= 7) return { continues: true, at: "" };
    cur = next;
  }
  const o = parseMinutes(cur.open) ?? 0;
  const c = parseMinutes(cur.close) ?? 0;
  // Closing at or before its own opening is the next day's clock.
  const ahead = days + (c <= o ? 1 : 0);
  const at = cur.close ?? "";
  const far = ahead * 1440 + c - nowMin >= 1440;
  return { continues: days > 0, at: far ? opensOnDay(ahead, dayIdx, at) : at };
}

/** The place's own numeric range, or "" — the chip falls back to price_level. */
export function derivePriceRange(row: Row): string {
  const raw = str(row.price_range);
  return raw && hasDigit(raw) ? raw : "";
}

// Derives live open/closed state from the weekly `hours` jsonb in the place's
// IANA timezone. Handles split shifts and overnight ranges (close <= open =>
// closes the next day). Unknown — `open_now: null`, empty opens/closes — when
// hours or the timezone are missing or unparseable (MESITA-2331): a guess in a
// fallback zone printed wrong times, and "no hours" read as "Closed". Never
// throws.
//
// Exported so the deck/catalog card deriver (lib/adapters/enrich-overview.ts)
// computes open/closed exactly the same way as the detail modal — one
// implementation, card + detail always agree.
export function computeOpenState(
  hours: unknown,
  tz: string | undefined,
): { open_now: boolean | null; opens_at: string; closes_at: string } {
  const fallback = { open_now: null, opens_at: "", closes_at: "" };
  const h = obj(hours);
  if (Object.keys(h).length === 0) return fallback;
  if (!tz || !tz.trim()) return fallback;
  let dayIdx: number;
  let nowMin: number;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date());
    const wd = parts.find((p) => p.type === "weekday")?.value ?? "";
    const hr = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    const mn = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    const wdMap = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    } as const;
    dayIdx = wdMap[wd as keyof typeof wdMap] ?? 0;
    nowMin = hr * 60 + mn;
  } catch {
    return fallback;
  }

  // Open around the clock, every day: there is no closing time to print.
  if (WEEK_KEYS.every((k) => arr<HourRange>(h[k]).some(isAllDay))) {
    return { open_now: true, opens_at: "", closes_at: "" };
  }

  const todayKey = WEEK_KEYS[dayIdx];
  const yKey = WEEK_KEYS[(dayIdx + 6) % 7];

  // Yesterday's overnight range still in progress this morning.
  for (const r of arr<HourRange>(h[yKey])) {
    const o = parseMinutes(r.open);
    const c = parseMinutes(r.close);
    if (o == null || c == null) continue;
    if (c <= o && nowMin < c) {
      return { open_now: true, opens_at: "", closes_at: r.close ?? "" };
    }
  }

  let nextOpen: { min: number; at: string } | null = null;
  for (const r of arr<HourRange>(h[todayKey])) {
    const o = parseMinutes(r.open);
    const c = parseMinutes(r.close);
    if (o == null || c == null) continue;
    const closing = trueClosing(h, dayIdx, nowMin, r);
    const within = c > o && !closing.continues
      ? nowMin >= o && nowMin < c
      : nowMin >= o; // overnight
    if (within) {
      return { open_now: true, opens_at: "", closes_at: closing.at };
    }
    if (o > nowMin && (!nextOpen || o < nextOpen.min)) {
      nextOpen = { min: o, at: r.open ?? "" };
    }
  }
  if (nextOpen)
    return { open_now: false, opens_at: nextOpen.at, closes_at: "" };

  // Closed today already — first opening of the next day with any hours.
  for (let i = 1; i <= 7; i += 1) {
    const k = WEEK_KEYS[(dayIdx + i) % 7];
    // The day's earliest valid opening, whatever order the ranges are stored in.
    let first: { min: number; at: string } | null = null;
    for (const r of arr<HourRange>(h[k])) {
      const o = parseMinutes(r.open);
      if (o == null || !r.open) continue;
      if (!first || o < first.min) first = { min: o, at: r.open };
    }
    if (first) {
      return {
        open_now: false,
        opens_at: opensOnDay(i, dayIdx, first.at),
        closes_at: "",
      };
    }
  }
  return fallback;
}

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * `opens_at` for an opening on a LATER day: "tomorrow 08:30", "Wed 08:30",
 * "next Tue 08:30" a week out. A bare "08:30" means later today and nothing
 * else (MESITA-2047) — on a Tuesday a place shut all day used to read "opens
 * 08:30" at 07:00, and Scroll now shows closed places, so the chip is read.
 * Every reader prints `opens ${opens_at}`, so the day rides inside the string.
 */
export function opensOnDay(
  daysAhead: number,
  dayIdx: number,
  time: string,
): string {
  if (daysAhead <= 0) return time;
  if (daysAhead === 1) return `tomorrow ${time}`;
  const day = WEEKDAY_SHORT[(dayIdx + daysAhead) % 7];
  return daysAhead >= 7 ? `next ${day} ${time}` : `${day} ${time}`;
}

export function hoursTable(hours: unknown): PlaceDetail["hours_table"] {
  const h = obj(hours);
  const out: PlaceDetail["hours_table"] = [];
  // No hours at all is unknown, not seven days "Closed" (MESITA-2331).
  if (Object.keys(h).length === 0) return out;
  for (const day of DAY_ORDER) {
    const ranges = arr<HourRange>(h[day]);
    if (ranges.length === 0) {
      out.push({ day: DAY_LABELS[day], range: "Closed" });
      continue;
    }
    // A whole day reads "Open 24 hours", never "00:00–23:59"; a range with a
    // time that does not parse is skipped, never printed as a dangling dash.
    const label = ranges
      .filter((r) => parseMinutes(r.open) != null && parseMinutes(r.close) != null)
      .map((r) => (isAllDay(r) ? OPEN_24_HOURS : `${r.open}–${r.close}`))
      .join(", ");
    // Nothing valid stored for the day is unknown, not "Closed".
    if (label) out.push({ day: DAY_LABELS[day], range: label });
  }
  return out;
}

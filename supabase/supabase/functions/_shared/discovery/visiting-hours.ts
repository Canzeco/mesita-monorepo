// Visiting hours (MESITA-5287): WHEN guests come, as a share of the place's
// own week. Not opening hours.
//
// Pato, 2026-11-30: "consider visiting not in absolute terms but in relative
// terms … of the whole week, how many visits are on that hour … built using
// either Foursquare data or Google data or inferred by an LLM … Deep Update,
// not Fast Update … Visiting hours is not the same as opening hours."
//
// place_profiles.visiting_hours = { source, at, share }, share[day][hour] =
// percent of the week's visits in that hour of that CALENDAR day on the
// place's own clock, 24 a day (Pato, 2026-12-01, MESITA-5364: "one per hour.
// Is cleaner"; 3-hour blocks before, and an old 8-a-day table reads as no
// table until the next build). Friday 01:00 is friday[1]. 2 decimals, summing
// to 100 (±0.5 from rounding).
// Stored as the source gave it, never masked by opening hours: Timing reads
// it against the hours at read time (local-time.ts availability).
//
// Sources, best first: google (Popular Times, from the Apify Google Maps run
// Deep Update already makes) > model (an estimate by the Enricher model).
// Foursquare's busy windows are not a source (Pato, 2026-11-30: "ignore the
// foursquare here"). The model never replaces a Google table; the same source
// refreshes its own table.

import { DAY_KEYS, VISITS_BLOCK_HOURS } from "../core/local-time.ts";

/** Hours per block and blocks per day. */
export const BLOCK_HOURS = VISITS_BLOCK_HOURS;
export const BLOCKS_PER_DAY = 24 / BLOCK_HOURS;
/** "00–01" … "23–24", for display (one label per hour). */
export const BLOCK_LABELS: readonly string[] = Array.from(
  { length: BLOCKS_PER_DAY },
  (_, i) => `${String(i * BLOCK_HOURS).padStart(2, "0")}–${String((i + 1) * BLOCK_HOURS).padStart(2, "0")}`,
);

export const VISITING_SOURCES = ["google", "model"] as const;
export type VisitingSource = (typeof VISITING_SOURCES)[number];
export type VisitingDay = (typeof DAY_KEYS)[number];
export type VisitingShare = Record<VisitingDay, number[]>;
export type VisitingHours = { source: VisitingSource; at: string; share: VisitingShare };

/** Monday first, for display. */
export const WEEK_MONDAY_FIRST: readonly VisitingDay[] = [
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
];

const RANK: Record<VisitingSource, number> = { google: 2, model: 1 };

/** A stored or candidate table, or null when it is not a valid one. */
export function parseVisitingHours(raw: unknown): VisitingHours | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (!VISITING_SOURCES.includes(o.source as VisitingSource)) return null;
  if (typeof o.at !== "string" || !Number.isFinite(Date.parse(o.at))) return null;
  const s = o.share;
  if (!s || typeof s !== "object" || Array.isArray(s)) return null;
  const share = {} as VisitingShare;
  let total = 0;
  for (const d of DAY_KEYS) {
    const row = (s as Record<string, unknown>)[d];
    if (!Array.isArray(row) || row.length !== BLOCKS_PER_DAY) return null;
    if (!row.every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)) return null;
    share[d] = row as number[];
    total += (row as number[]).reduce((a, b) => a + b, 0);
  }
  if (Object.keys(s).length !== 7 || total <= 0) return null;
  return { source: o.source as VisitingSource, at: o.at, share };
}

/** The writePlace check for the column (place-doc.ts). */
export const VisitingHoursSchema = {
  parse(v: unknown): { ok: boolean; error?: string } {
    if (v === null) return { ok: true };
    return parseVisitingHours(v) ? { ok: true } : { ok: false, error: "not a visiting hours table" };
  },
};

/** 7 days of non-negative weights (24 per day by hour, or one per block) →
 *  block shares summing to 100, 2 decimals. Hours add up into their block.
 *  Null when every weight is 0. */
export function toShares(weights: Record<VisitingDay, number[]>): VisitingShare | null {
  const blocks = {} as Record<VisitingDay, number[]>;
  let total = 0;
  for (const d of DAY_KEYS) {
    const row = weights[d];
    const per = row.length / BLOCKS_PER_DAY;
    blocks[d] = Array.from({ length: BLOCKS_PER_DAY }, (_, b) => {
      let v = 0;
      for (let i = b * per; i < (b + 1) * per; i++) v += row[i];
      return v;
    });
    for (const v of blocks[d]) total += v;
  }
  if (!(total > 0)) return null;
  const share = {} as VisitingShare;
  for (const d of DAY_KEYS) share[d] = blocks[d].map((w) => Math.round((w / total) * 10000) / 100);
  return share;
}

function emptyWeek(): Record<VisitingDay, number[]> {
  const w = {} as Record<VisitingDay, number[]>;
  for (const d of DAY_KEYS) w[d] = new Array(24).fill(0);
  return w;
}

const GOOGLE_DAY: Record<string, VisitingDay> = {
  Mo: "monday", Tu: "tuesday", We: "wednesday", Th: "thursday", Fr: "friday", Sa: "saturday", Su: "sunday",
};

/** Google's Popular Times day runs from about 05:00 to 04:59 the next
 *  morning, so a day's hours 0–4 are the NEXT calendar day (MESITA-5370,
 *  Pato: "friday late hours means saturday morning, not friday morning"). */
export const GOOGLE_DAY_STARTS_HOUR = 5;
const DAY_AFTER: Record<VisitingDay, VisitingDay> = {
  monday: "tuesday", tuesday: "wednesday", wednesday: "thursday", thursday: "friday",
  friday: "saturday", saturday: "sunday", sunday: "monday",
};

/** Google Popular Times (the Apify item's popularTimesHistogram: {Mo: [{hour,
 *  occupancyPercent}], …}) → shares on the place's calendar days. An entry
 *  belongs to the next calendar day when its hour is before 05:00 or it
 *  comes after the day's list wraps past 23 (Google's "Friday" chart ends at
 *  Saturday's small hours). Null when absent or all zero. */
export function sharesFromGoogle(histogram: unknown): VisitingShare | null {
  if (!histogram || typeof histogram !== "object" || Array.isArray(histogram)) return null;
  const w = emptyWeek();
  for (const [k, entries] of Object.entries(histogram as Record<string, unknown>)) {
    const day = GOOGLE_DAY[k];
    if (!day || !Array.isArray(entries)) continue;
    let wrapped = false;
    let prev = -1;
    for (const e of entries) {
      if (!e || typeof e !== "object") continue;
      const hour = Number((e as Record<string, unknown>).hour);
      const pct = Number((e as Record<string, unknown>).occupancyPercent);
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
      if (hour < prev) wrapped = true;
      prev = hour;
      if (!Number.isFinite(pct) || pct <= 0) continue;
      const calendarDay = wrapped || hour < GOOGLE_DAY_STARTS_HOUR ? DAY_AFTER[day] : day;
      w[calendarDay][hour] += pct;
    }
  }
  return toShares(w);
}

/** The model's reply ({monday: [24 integers 0–100, one per hour], …})
 *  → shares. Anything
 *  else (missing day, wrong length, non-integer, out of range, all zero) is
 *  null: a failed build. */
export function sharesFromModel(reply: unknown): VisitingShare | null {
  if (!reply || typeof reply !== "object" || Array.isArray(reply)) return null;
  const w = {} as Record<VisitingDay, number[]>;
  for (const d of DAY_KEYS) {
    const row = (reply as Record<string, unknown>)[d];
    if (!Array.isArray(row) || row.length !== BLOCKS_PER_DAY) return null;
    w[d] = [];
    for (const v of row) {
      if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 100) return null;
      w[d].push(v);
    }
  }
  return toShares(w);
}

/** Keep the stored table or take the candidate: a lower source never replaces
 *  a higher one; the same source refreshes. */
export function shouldReplace(stored: VisitingHours | null, candidate: VisitingSource): boolean {
  return !stored || RANK[candidate] >= RANK[stored.source];
}

export function visitingTable(source: VisitingSource, share: VisitingShare, at: Date = new Date()): VisitingHours {
  return { source, at: at.toISOString(), share };
}

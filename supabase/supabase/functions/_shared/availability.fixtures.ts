// Timing availability fixtures (MESITA-5250). ONE list, asserted twice:
// local-time.test.ts runs it through TS `availability()`, and
// tests/database/catalog_rank_lanes.test.sql asserts the same rows through
// SQL `discovery_availability` (copied by hand: a change here is a change
// there). Window 10 hours (MESITA-5266). Since MESITA-5287 every usable minute weighs b of
// its 3-hour block (Visiting hours); with no table b = ½, so x is half of the old value. Mexico City is UTC−6 with no DST;
// 2026-12-02 is a Wednesday.

type Hours = Record<string, Array<{ open: string; close: string }>> | null;

export type AvailabilityFixture = {
  name: string;
  hours: Hours;
  zone: string;
  at: string;
  /** Visiting hours table (MESITA-5287); absent = none, every open hour ½. */
  visits?: { share: Record<string, number[]> };
  /** Expected x, to 4 decimals; null = no hours. */
  x: number | null;
};

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** A share table from per-day busy 3-hour blocks (0 = 00–03 … 7 = 21–24):
 *  listed blocks weigh 3, others 1. */
function visitsTable(busy: Record<string, number[]>): { share: Record<string, number[]> } {
  const share: Record<string, number[]> = {};
  for (const d of DAYS) share[d] = Array.from({ length: 8 }, (_, b) => ((busy[d] ?? []).includes(b) ? 3 : 1));
  return { share };
}
const FLAT = visitsTable({});

const WED_18 = "2026-12-03T00:00:00Z"; // Wednesday 18:00 in Mexico City
const WED_23 = "2026-12-03T05:00:00Z"; // Wednesday 23:00
const WED_14 = "2026-12-02T20:00:00Z"; // Wednesday 14:00
const FRI_01 = "2026-12-04T07:00:00Z"; // Friday 01:00 (Thursday night)
const ALL_DAY = { open: "00:00", close: "00:00" };
const MX = "America/Mexico_City";

export const AVAILABILITY_FIXTURES: AvailabilityFixture[] = [
  { name: "closed until tomorrow", hours: { wednesday: [{ open: "08:00", close: "16:00" }] }, zone: MX, at: WED_18, x: 0 },
  { name: "opens in 90 min", hours: { wednesday: [{ open: "19:30", close: "23:00" }] }, zone: MX, at: WED_18, x: 0.1506 },
  { name: "closes in 90 min", hours: { wednesday: [{ open: "12:00", close: "19:30" }] }, zone: MX, at: WED_18, x: 0.2029 },
  { name: "closes in 2h", hours: { wednesday: [{ open: "12:00", close: "20:00" }] }, zone: MX, at: WED_18, x: 0.2901 },
  { name: "opens in 30 min", hours: { wednesday: [{ open: "18:30", close: "23:00" }] }, zone: MX, at: WED_18, x: 0.3276 },
  { name: "open now, closes in 4h", hours: { wednesday: [{ open: "12:00", close: "22:00" }] }, zone: MX, at: WED_18, x: 0.4479 },
  { name: "closes within 45 min", hours: { wednesday: [{ open: "12:00", close: "18:30" }] }, zone: MX, at: WED_18, x: 0 },
  {
    name: "24/7 (00:00–00:00 every day)",
    hours: {
      sunday: [ALL_DAY], monday: [ALL_DAY], tuesday: [ALL_DAY], wednesday: [ALL_DAY],
      thursday: [ALL_DAY], friday: [ALL_DAY], saturday: [ALL_DAY],
    },
    zone: MX,
    at: WED_23,
    x: 0.5,
  },
  {
    name: "18:00–24:00 then 00:00–02:00 joins across midnight",
    hours: { wednesday: [{ open: "18:00", close: "24:00" }], thursday: [{ open: "00:00", close: "02:00" }] },
    zone: MX,
    at: WED_23,
    x: 0.3953,
  },
  { name: "overnight range 20:00–03:00", hours: { wednesday: [{ open: "20:00", close: "03:00" }] }, zone: MX, at: WED_23, x: 0.4479 },
  {
    name: "split shift: lunch closes, dinner opens inside the window",
    hours: { wednesday: [{ open: "13:00", close: "15:30" }, { open: "16:00", close: "23:00" }] },
    zone: MX,
    at: WED_14,
    x: 0.3264,
  },
  { name: "no hours", hours: {}, zone: MX, at: WED_18, x: null },
  {
    // DST ends 2026-11-01 02:00 in Tijuana: the 03:00 close is 3h30 of real
    // time after 00:30, not the 2h30 the wall clock shows (x 0.8522, not 0.7034).
    name: "Tijuana DST night: real minutes, not wall-clock minutes",
    hours: { saturday: [{ open: "20:00", close: "03:00" }] },
    zone: "America/Tijuana",
    at: "2026-11-01T07:30:00Z",
    x: 0.4261,
  },
  // Visiting hours (MESITA-5287). Open 12:00–22:00 on Wednesday, read at 18:00.
  {
    name: "visits: busy 18–21 and 21–24",
    hours: { wednesday: [{ open: "12:00", close: "22:00" }] },
    zone: MX,
    at: WED_18,
    visits: visitsTable({ wednesday: [6, 7] }),
    x: 0.6718,
  },
  {
    name: "visits: busy only 12–15, so the evening is quiet",
    hours: { wednesday: [{ open: "12:00", close: "22:00" }] },
    zone: MX,
    at: WED_18,
    visits: visitsTable({ wednesday: [4] }),
    x: 0.2986,
  },
  {
    name: "visits: a flat week reads like no table",
    hours: { wednesday: [{ open: "12:00", close: "22:00" }] },
    zone: MX,
    at: WED_18,
    visits: FLAT,
    x: 0.4479,
  },
  {
    name: "visits: a club at 01:00 on Friday, busiest after midnight (friday 00–03)",
    hours: { thursday: [{ open: "20:00", close: "03:00" }] },
    zone: MX,
    at: FRI_01,
    visits: visitsTable({ friday: [0] }),
    x: 0.5221,
  },
];

// Timing availability fixtures (MESITA-5250). ONE list, asserted twice:
// local-time.test.ts runs it through TS `availability()`, and
// tests/database/catalog_rank_lanes.test.sql asserts the same rows through
// SQL `discovery_availability` (copied by hand: a change here is a change
// there). Window 10 hours (MESITA-5266). Since MESITA-5364 the value is Rush:
// every usable minute weighs its hour's Rush units: all 1680 a week land on
// the open hours (MESITA-5371), by the Visiting hours shares, else evenly, so
// a place open few hours reads high while open; 24/7 reads 10, so an
// evenly busy place open the whole window reads 10. Mexico City is UTC−6 with no DST;
// 2026-12-02 is a Wednesday.

type Hours = Record<string, Array<{ open: string; close: string }>> | null;

export type AvailabilityFixture = {
  name: string;
  hours: Hours;
  zone: string;
  at: string;
  /** Visiting hours table (MESITA-5287); absent = none, every hour 10 units. */
  visits?: { share: Record<string, number[]> };
  /** Expected Rush now, to 4 decimals; null = no hours. */
  x: number | null;
};

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** An hourly share table (24 a day) from per-day busy 3-hour stretches
 *  (0 = 00–03 … 7 = 21–24): their hours weigh 3, others 1. */
function visitsTable(busy: Record<string, number[]>): { share: Record<string, number[]> } {
  const share: Record<string, number[]> = {};
  for (const d of DAYS) share[d] = Array.from({ length: 24 }, (_, h) => ((busy[d] ?? []).includes(Math.floor(h / 3)) ? 3 : 1));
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
  { name: "opens in 90 min", hours: { wednesday: [{ open: "19:30", close: "23:00" }] }, zone: MX, at: WED_18, x: 126.5425 },
  { name: "closes in 90 min", hours: { wednesday: [{ open: "12:00", close: "19:30" }] }, zone: MX, at: WED_18, x: 85.2165 },
  { name: "closes in 2h", hours: { wednesday: [{ open: "12:00", close: "20:00" }] }, zone: MX, at: WED_18, x: 121.8248 },
  { name: "opens in 30 min", hours: { wednesday: [{ open: "18:30", close: "23:00" }] }, zone: MX, at: WED_18, x: 220.144 },
  { name: "open now, closes in 4h", hours: { wednesday: [{ open: "12:00", close: "22:00" }] }, zone: MX, at: WED_18, x: 150.4881 },
  { name: "closes within 45 min", hours: { wednesday: [{ open: "12:00", close: "18:30" }] }, zone: MX, at: WED_18, x: 0 },
  {
    name: "24/7 (00:00–00:00 every day)",
    hours: {
      sunday: [ALL_DAY], monday: [ALL_DAY], tuesday: [ALL_DAY], wednesday: [ALL_DAY],
      thursday: [ALL_DAY], friday: [ALL_DAY], saturday: [ALL_DAY],
    },
    zone: MX,
    at: WED_23,
    x: 10,
  },
  {
    name: "18:00–24:00 then 00:00–02:00 joins across midnight",
    hours: { wednesday: [{ open: "18:00", close: "24:00" }], thursday: [{ open: "00:00", close: "02:00" }] },
    zone: MX,
    at: WED_23,
    x: 166.0151,
  },
  { name: "overnight range 20:00–03:00", hours: { wednesday: [{ open: "20:00", close: "03:00" }] }, zone: MX, at: WED_23, x: 214.9831 },
  {
    name: "split shift: lunch closes, dinner opens inside the window",
    hours: { wednesday: [{ open: "13:00", close: "15:30" }, { open: "16:00", close: "23:00" }] },
    zone: MX,
    at: WED_14,
    x: 109.6619,
  },
  { name: "no hours", hours: {}, zone: MX, at: WED_18, x: null },
  {
    // DST ends 2026-11-01 02:00 in Tijuana: the 03:00 close is 3h30 of real
    // time after 00:30, not the 2h30 the wall clock shows (x 0.8522, not 0.7034).
    name: "Tijuana DST night: real minutes, not wall-clock minutes",
    hours: { saturday: [{ open: "20:00", close: "03:00" }] },
    zone: "America/Tijuana",
    at: "2026-11-01T07:30:00Z",
    x: 204.5235,
  },
  // Visiting hours (MESITA-5287). Open 12:00–22:00 on Wednesday, read at 18:00.
  {
    name: "visits: busy 18–21 and 21–24",
    hours: { wednesday: [{ open: "12:00", close: "22:00" }] },
    zone: MX,
    at: WED_18,
    visits: visitsTable({ wednesday: [6, 7] }),
    x: 250.8136,
  },
  {
    name: "visits: busy only 12–15, so the evening is quiet",
    hours: { wednesday: [{ open: "12:00", close: "22:00" }] },
    zone: MX,
    at: WED_18,
    visits: visitsTable({ wednesday: [4] }),
    x: 94.0551,
  },
  {
    name: "visits: a flat week reads like no table",
    hours: { wednesday: [{ open: "12:00", close: "22:00" }] },
    zone: MX,
    at: WED_18,
    visits: FLAT,
    x: 150.4881,
  },
  {
    name: "visits: a club at 01:00 on Friday, busiest after midnight (friday 00–03)",
    hours: { thursday: [{ open: "20:00", close: "03:00" }] },
    zone: MX,
    at: FRI_01,
    visits: visitsTable({ friday: [0] }),
    x: 224.9074,
  },
];

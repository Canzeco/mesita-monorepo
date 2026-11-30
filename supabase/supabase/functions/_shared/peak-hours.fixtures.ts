// Peak fixtures (MESITA-5287). ONE list, asserted twice: peak-hours.test.ts
// runs it through TS `peakFit()`, and tests/database/catalog_rank_lanes.test.sql
// asserts the same rows through SQL `discovery_peak` (copied by hand: a
// change here is a change there). Mexico City is UTC−6 with no DST; Cancún
// UTC−5. 2026-12-02 is a Wednesday (Foursquare day 3).

type Window = { day: number; open: string; close: string };

export type PeakFixture = {
  name: string;
  peakHours: Window[] | null;
  families: string[];
  zone: string;
  at: string;
  /** Expected x, to 4 decimals; null = unknown. */
  x: number | null;
};

const MX = "America/Mexico_City";
const WED_EVENING: Window[] = [{ day: 3, open: "1800", close: "+0000" }];

export const PEAK_FIXTURES: PeakFixture[] = [
  { name: "inside a busy window", peakHours: WED_EVENING, families: [], zone: MX, at: "2026-12-03T03:00:00Z", x: 1 },
  { name: "30 min before a busy window", peakHours: WED_EVENING, families: [], zone: MX, at: "2026-12-02T23:30:00Z", x: 0.5 },
  { name: "Foursquare wins over the family: tacos busy at noon", peakHours: [{ day: 3, open: "1100", close: "1500" }], families: ["tacos"], zone: MX, at: "2026-12-02T18:00:00Z", x: 1 },
  { name: "far from every busy window", peakHours: WED_EVENING, families: ["tacos"], zone: MX, at: "2026-12-02T16:00:00Z", x: 0 },
  { name: "Tuesday's window runs past midnight", peakHours: [{ day: 2, open: "2200", close: "+0200" }], families: [], zone: MX, at: "2026-12-02T07:00:00Z", x: 1 },
  { name: "Sunday's window wraps into Monday", peakHours: [{ day: 7, open: "2200", close: "+0100" }], families: [], zone: MX, at: "2026-11-30T06:30:00Z", x: 1 },
  { name: "no windows: tacos at noon", peakHours: [], families: ["tacos"], zone: MX, at: "2026-12-02T18:00:00Z", x: 0 },
  { name: "no windows: tacos at 21:00", peakHours: null, families: ["tacos"], zone: MX, at: "2026-12-03T03:00:00Z", x: 1 },
  { name: "no windows: tacos at 08:00", peakHours: null, families: ["tacos"], zone: MX, at: "2026-12-02T14:00:00Z", x: 0.5 },
  { name: "no windows: restaurants are not judged, tacos are", peakHours: null, families: ["restaurants", "tacos"], zone: MX, at: "2026-12-02T18:00:00Z", x: 0 },
  { name: "no windows: breakfast + dinner at 20:00", peakHours: null, families: ["breakfast", "dinner"], zone: MX, at: "2026-12-03T02:00:00Z", x: 1 },
  { name: "no windows: club at 01:00", peakHours: null, families: ["night_out"], zone: MX, at: "2026-12-02T07:00:00Z", x: 1 },
  { name: "no windows: coffee at 07:00 in Cancún", peakHours: null, families: ["coffee"], zone: "America/Cancun", at: "2026-12-02T12:00:00Z", x: 1 },
  { name: "unknown: pizza with no windows", peakHours: null, families: ["pizza", "restaurants"], zone: MX, at: "2026-12-02T18:00:00Z", x: null },
];

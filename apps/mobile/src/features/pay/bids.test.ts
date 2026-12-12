// MONEY (MESITA-6543): the falling bonus the bid screens tick between two
// reads is the server's rule (bidBonusBps, _shared/wallet/bids.ts): 50%
// falling 2 points a minute to 20%, where the bid ends (MESITA-6762),
// paid in whole pesos, rounded down. MX$1,000 at 70.42% is MX$1,704.

import { bonusBpsAt, bonusCentsAt, type Bid } from "./bids";

const live = (secondsLeft: number, bonusBps: number): Pick<Bid, "status" | "bonus_bps" | "seconds_left" | "floor_bps" | "decay_bps_per_min"> => ({
  status: "live",
  bonus_bps: bonusBps,
  seconds_left: secondsLeft,
  floor_bps: 2000,
  decay_bps_per_min: 200,
});

test("a live bid's bonus falls 2 points a minute from the server's read and stops at 20%", () => {
  const readAt = 1_000_000;
  expect(bonusBpsAt(live(900, 5000), readAt, readAt)).toBe(5000);
  expect(bonusBpsAt(live(900, 5000), readAt, readAt + 60_000)).toBe(4800);
  expect(bonusBpsAt(live(900, 5000), readAt, readAt + 15 * 60_000)).toBe(2000);
  // Never under the floor, however long the phone waits for the next read.
  expect(bonusBpsAt(live(900, 5000), readAt, readAt + 45 * 60_000)).toBe(2000);
  // Never above what the server read, even with a clock that ran back.
  expect(bonusBpsAt(live(600, 4000), readAt, readAt - 60_000)).toBe(4000);
});

test("a won bid keeps its won bonus", () => {
  expect(bonusBpsAt({ ...live(0, 7042), status: "paid_bonus_pending" }, 0, 10 * 60_000)).toBe(7042);
});

test("the bonus is paid in whole pesos, rounded down: MX$1,000 at 70.42% is MX$704", () => {
  expect(bonusCentsAt(100000, 7042)).toBe(70400);
  expect(bonusCentsAt(20000, 2000)).toBe(4000);
  expect(bonusCentsAt(50000, 9999)).toBe(49900);
});

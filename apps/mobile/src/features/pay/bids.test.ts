// MONEY (MESITA-6543): the falling bonus the bid screens tick between two
// reads is the server's rule (bidBonusBps, _shared/wallet/bids.ts): 50%
// falling 1 point every 2 minutes to 20%, where the bid ends (MESITA-6953),
// paid in whole pesos, rounded down. MX$1,000 at 70.42% is MX$1,704.

import { amountsFor, bidCurrencyFor, bonusBpsAt, bonusCentsAt, middleAmount, type Bid, type BidPlace } from "./bids";

const live = (secondsLeft: number, bonusBps: number): Pick<Bid, "status" | "bonus_bps" | "seconds_left" | "floor_bps" | "decay_bps_per_min"> => ({
  status: "live",
  bonus_bps: bonusBps,
  seconds_left: secondsLeft,
  floor_bps: 2000,
  decay_bps_per_min: 50,
});

test("a live bid's bonus falls 1 point every 2 minutes from the server's read and stops at 20%", () => {
  const readAt = 1_000_000;
  expect(bonusBpsAt(live(3600, 5000), readAt, readAt)).toBe(5000);
  expect(bonusBpsAt(live(3600, 5000), readAt, readAt + 2 * 60_000)).toBe(4900);
  expect(bonusBpsAt(live(3600, 5000), readAt, readAt + 30 * 60_000)).toBe(3500);
  expect(bonusBpsAt(live(3600, 5000), readAt, readAt + 60 * 60_000)).toBe(2000);
  // Never under the floor, however long the phone waits for the next read.
  expect(bonusBpsAt(live(3600, 5000), readAt, readAt + 90 * 60_000)).toBe(2000);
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

// MESITA-6773: a bid is in its places' currency, one per bid.
const place = (id: string, currency: string): BidPlace => ({ place_id: id, name: id, photo: null, address: null, lat: null, lng: null, distance_m: null, saved: false, currency });
const rules = { currency: "mxn", amounts_cents: [20000, 50000, 100000], amounts_by_currency: {} as Record<string, number[]> };

test("the bonus is whole dollars in dollars: US$50 at 41% is US$20", () => {
  expect(bonusCentsAt(5000, 4100)).toBe(2000);
  expect(bonusCentsAt(2000, 4799)).toBe(900);
});

test("the amounts follow the bid's currency: pesos MX$200, 500, 1,000; dollars US$20 to US$500", () => {
  expect(amountsFor(rules, "mxn")).toEqual([20000, 50000, 100000]);
  expect(amountsFor(rules, "usd")).toEqual([2000, 5000, 10000, 20000, 50000]);
  expect(amountsFor(rules, "cad")).toEqual([]);
  expect(middleAmount([2000, 5000, 10000, 20000, 50000])).toBe(10000);
  expect(middleAmount([20000, 50000, 100000])).toBe(50000);
});

test("the bid's currency is its picked places', else the nearest place's", () => {
  const places = [place("us1", "usd"), place("mx1", "mxn")];
  expect(bidCurrencyFor(places, new Set(), rules)).toBe("usd");
  expect(bidCurrencyFor(places, new Set(["mx1"]), rules)).toBe("mxn");
  expect(bidCurrencyFor([], new Set(), rules)).toBe("mxn");
});

// MONEY (MESITA-6543; the fixed bid, MESITA-7662): a bid is a Small Bid or a
// Big Bid at the server's price and fixed bonus, in its places' currency. The
// bonus is paid in whole pesos or whole dollars, rounded down. A place with
// no bids left for the size is never sent a bid.

import { bidAgain, bidBonus, bidCurrencyFor, bidPlaces, canPick, keepPickable, offerBonusCents, offerFor, seedPlaces, seedSize, sizesFor, takesBidNow, type Bid, type BidPlace, type BidRules } from "./bids";

const rules: Pick<BidRules, "sizes_by_currency" | "max_places"> = {
  sizes_by_currency: {
    mxn: [
      { key: "small", amount_cents: 20000, bonus_bps: 5000 },
      { key: "big", amount_cents: 200000, bonus_bps: 6000 },
    ],
    usd: [
      { key: "small", amount_cents: 1000, bonus_bps: 5000 },
      { key: "big", amount_cents: 10000, bonus_bps: 6000 },
    ],
  },
  max_places: 20,
};

const place = (id: string, currency: string, left: BidPlace["bids_left"] = null): BidPlace => ({ place_id: id, name: id, photo: null, address: null, lat: null, lng: null, distance_m: null, saved: false, currency, bids_left: left });

const bid = (over: Partial<Bid>): Bid => ({
  id: "b1",
  status: "expired",
  amount_cents: 20000,
  currency: "mxn",
  bonus_bps: 5000,
  bonus_cents: 0,
  credit_cents: 0,
  created_at: "2026-12-22T18:00:00Z",
  expires_at: "2026-12-22T18:10:00Z",
  seconds_left: 0,
  accepting: false,
  accepted_at: null,
  bonus_available_at: null,
  place_ids: ["a", "b"],
  accepted_place_id: null,
  show_profile: false,
  card_pm_id: null,
  size: null,
  places: null,
  ...over,
});

test("the bonus of each size, in pesos: MX$200 at 50% is MX$100, MX$2,000 at 60% is MX$1,200", () => {
  const [small, big] = sizesFor(rules, "mxn");
  expect([small.amountCents, offerBonusCents(small)]).toEqual([20000, 10000]);
  expect([big.amountCents, offerBonusCents(big)]).toEqual([200000, 120000]);
});

test("the bonus of each size, in dollars: US$10 at 50% is US$5, US$100 at 60% is US$60", () => {
  const [small, big] = sizesFor(rules, "usd");
  expect([small.amountCents, offerBonusCents(small)]).toEqual([1000, 500]);
  expect([big.amountCents, offerBonusCents(big)]).toEqual([10000, 6000]);
});

test("the bonus is whole units, rounded down, and the server's own amount wins on a bid", () => {
  // US$10 at 55% would be US$5.50: US$5.
  expect(offerBonusCents({ key: "small", amountCents: 1000, bonusBps: 5500 })).toBe(500);
  expect(bidBonus({ amount_cents: 20000, bonus_bps: 5000, bonus_cents: 0 })).toBe(10000);
  expect(bidBonus({ amount_cents: 20000, bonus_bps: 5000, bonus_cents: 9900 })).toBe(9900);
});

test("Send a bid shows the Small Bid first, then the size the guest picked", () => {
  const sizes = sizesFor(rules, "mxn");
  expect(offerFor(sizes, null)?.key).toBe("small");
  expect(offerFor(sizes, "big")?.amountCents).toBe(200000);
  expect(offerFor([], "big")).toBeNull();
});

test("an older server that sends no sizes: the shared table's amounts, and no bonus is shown", () => {
  const sizes = sizesFor({ sizes_by_currency: {} }, "mxn");
  expect(sizes.map((s) => [s.key, s.amountCents])).toEqual([["small", 20000], ["big", 200000]]);
  expect(offerBonusCents(sizes[0])).toBeNull();
  // Bids are off in any other currency.
  expect(sizesFor(rules, "cad")).toEqual([]);
});

test("the bid's currency is its picked places', else the nearest place's, else pesos", () => {
  const places = [place("us1", "usd"), place("mx1", "mxn")];
  expect(bidCurrencyFor(places, new Set())).toBe("usd");
  expect(bidCurrencyFor(places, new Set(["mx1"]))).toBe("mxn");
  expect(bidCurrencyFor([], new Set())).toBe("mxn");
});

test("a place with no bids left for the size cannot be picked; one that says nothing can", () => {
  expect(canPick(place("a", "mxn", { small: 0, big: 3 }), "small")).toBe(false);
  expect(canPick(place("a", "mxn", { small: 0, big: 3 }), "big")).toBe(true);
  expect(canPick(place("a", "mxn"), "big")).toBe(true);
  expect(canPick(place("a", "mxn", { small: null, big: 0 }), "small")).toBe(true);
});

test("a bid opened from a place starts with that place, on a size it still takes", () => {
  const places = [place("a", "mxn", { small: 0, big: 3 }), place("b", "usd")];
  const mxn = sizesFor(rules, "mxn");
  expect(seedPlaces("a", places)).toEqual(["a"]);
  // A place that takes no bid now is not picked; neither is no place at all.
  expect(seedPlaces("gone", places)).toEqual([]);
  expect(seedPlaces(undefined, places)).toEqual([]);
  expect(seedSize("a", places, mxn)).toBe("big");
  expect(seedSize("b", places, sizesFor(rules, "usd"))).toBe("small");
  expect(seedSize("gone", places, mxn)).toBeNull();
  expect(seedSize("a", [place("a", "mxn", { small: 0, big: 0 })], mxn)).toBeNull();
});

test("a Bid button shows only where the read lists the place with a bid left", () => {
  const places = [place("a", "mxn", { small: 0, big: 3 }), place("full", "mxn", { small: 0, big: 0 }), place("old", "mxn")];
  expect(takesBidNow("a", places)).toBe(true);
  // An older server says nothing of what is left: the place can be picked.
  expect(takesBidNow("old", places)).toBe(true);
  // No room for either size, or not in the read (no Stripe, no Commerce): no bid.
  expect(takesBidNow("full", places)).toBe(false);
  expect(takesBidNow("gone", places)).toBe(false);
});

test("changing the size drops the picked places that have none left for it", () => {
  const places = [place("a", "mxn", { small: 2, big: 0 }), place("b", "mxn", { small: 2, big: 1 }), place("c", "mxn")];
  const { kept, dropped } = keepPickable(new Set(["a", "b", "c"]), places, "big");
  expect([...kept]).toEqual(["b", "c"]);
  expect(dropped).toBe(1);
});

test("Send to more places keeps the size and only the places that can still take it", () => {
  const read = { rules, places: [place("a", "mxn", { small: 0, big: 1 }), place("b", "mxn", { small: 1, big: 1 })] };
  expect(bidAgain(bid({ place_ids: ["a", "b", "gone"] }), read)).toEqual({ bidId: "b1", size: "small", placeIds: ["b"], dropped: 2, more: true, newCard: false });
  expect(bidAgain(bid({ status: "failed", amount_cents: 200000, size: "big" }), read)).toMatchObject({ size: "big", placeIds: ["a", "b"], more: false, newCard: true });
  expect(bidAgain(bid({ status: "live" }), read)).toBeNull();
});

test("an older server's bid without each place's answer still reads: waiting while live, then the winner and the rest", () => {
  expect(bidPlaces(bid({ status: "live" }))).toEqual([{ place_id: "a", answer: "waiting" }, { place_id: "b", answer: "waiting" }]);
  expect(bidPlaces(bid({ status: "paid_bonus_pending", accepted_place_id: "b" }))).toEqual([{ place_id: "a", answer: "no_answer" }, { place_id: "b", answer: "accepted" }]);
  expect(bidPlaces(bid({ places: [{ place_id: "a", answer: "not_now", answered_at: null }] }))).toEqual([{ place_id: "a", answer: "not_now" }]);
});

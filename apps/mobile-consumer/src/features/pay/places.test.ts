import { acceptsCredits, orderPlaces, passesShow, type PayPlace } from "./places";

function place(patch: Partial<PayPlace>): PayPlace {
  return {
    place_id: "p",
    name: "Place",
    photo: null,
    distance_m: null,
    ...patch,
  };
}

test("cashback is off: a percent alone no longer accepts credits", () => {
  const p = place({ offers_ok: true, credits_ok: false, offers: { sell: [], welcome_pct: 5 } });
  expect(acceptsCredits(p)).toBe(false);
});

test("a credits flag accepts credits", () => {
  const p = place({ credits_ok: true, offers_ok: true, offers: { sell: [], welcome_pct: 0 } });
  expect(acceptsCredits(p)).toBe(true);
});

test("Pay Bill has no cashback filter: every place shows", () => {
  expect(passesShow(place({}), "pay", "one")).toBe(true);
});

// The Pay Bill order decides which place a guest pays at (MESITA-5179):
// places with credits first, nearest first among them, the rest unchanged.
const ORDER = [
  place({ place_id: "near-none", name: "near-none", distance_m: 100, available_cents: 0 }),
  place({ place_id: "far-credit", name: "far-credit", distance_m: 900, available_cents: 5000 }),
  place({ place_id: "mid-none", name: "mid-none", distance_m: 500 }),
  place({ place_id: "near-credit", name: "near-credit", distance_m: 300, available_cents: 100 }),
];
const ids = (list: PayPlace[]) => list.map((p) => p.place_id);

test("Pay Bill puts credit places first, nearest first, then the rest in distance order", () => {
  expect(ids(orderPlaces(ORDER, true, "pay"))).toEqual(["near-credit", "far-credit", "near-none", "mid-none"]);
});

test("Pay Bill without a location: credits first, then by name", () => {
  expect(ids(orderPlaces(ORDER, false, "pay"))).toEqual(["far-credit", "near-credit", "mid-none", "near-none"]);
});

test("Prepay's order ignores credits", () => {
  expect(ids(orderPlaces(ORDER, true, "prepay"))).toEqual(["near-none", "near-credit", "mid-none", "far-credit"]);
});

import { acceptsCredits, passesShow, type PayPlace } from "./places";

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

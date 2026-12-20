import { acceptsCredits, type PayPlace } from "./places";

function place(patch: Partial<PayPlace>): PayPlace {
  return {
    place_id: "p",
    name: "Place",
    photo: null,
    distance_m: null,
    ...patch,
  };
}

test("offers on, credits off: the place does not accept credits", () => {
  const p = place({ offers_ok: true, credits_ok: false, offers: { sell: [] } });
  expect(acceptsCredits(p)).toBe(false);
});

test("a credits flag accepts credits", () => {
  const p = place({ credits_ok: true, offers_ok: true, offers: { sell: [] } });
  expect(acceptsCredits(p)).toBe(true);
});

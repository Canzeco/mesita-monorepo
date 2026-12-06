import { cardExpired, pickCard } from "@/lib/card";

// Money path (MESITA-5992): the card a purchase charges.

const lastDay = new Date(2029, 7, 31, 23, 30); // 31 August 2029, late evening

test("a card pays through the whole of its expiry month", () => {
  expect(cardExpired({ exp_month: 8, exp_year: 2029 }, lastDay)).toBe(false);
  expect(cardExpired({ exp_month: 7, exp_year: 2029 }, lastDay)).toBe(true);
  expect(cardExpired({ exp_month: 1, exp_year: 2030 }, lastDay)).toBe(false);
  expect(cardExpired({ exp_month: 12, exp_year: 2028 }, lastDay)).toBe(true);
  // An unknown expiry never pays.
  expect(cardExpired({ exp_month: 0, exp_year: 0 }, lastDay)).toBe(true);
});

test("the first card not expired is the one picked, as on the web", () => {
  const cards = [
    { id: "old", exp_month: 7, exp_year: 2029 },
    { id: "a", exp_month: 8, exp_year: 2029 },
    { id: "b", exp_month: 9, exp_year: 2031 },
  ];
  expect(pickCard(cards, lastDay)?.id).toBe("a");
  expect(pickCard(cards.slice(0, 1), lastDay)).toBeNull();
  expect(pickCard([], lastDay)).toBeNull();
});

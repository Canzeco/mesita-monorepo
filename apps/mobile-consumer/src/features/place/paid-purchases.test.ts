import { paidPurchases, paidSinceCheckout } from "./paid-purchases";

// MESITA-5886 (money): the Offers screen's pick clears only on a purchase the
// buy screen saw paid, never on a gift's credit or on credit spent.

test("only a new paid purchase id, after the checkout opened, is a purchase", () => {
  // No checkout open: nothing is a purchase of this screen's.
  expect(paidSinceCheckout(undefined, "pi_1")).toBe(false);
  // Checkout opened with nothing paid before; still nothing paid.
  expect(paidSinceCheckout(null, null)).toBe(false);
  // A purchase paid since: the pick clears.
  expect(paidSinceCheckout(null, "pi_1")).toBe(true);
  // An older purchase, seen before the checkout opened, is not this one.
  expect(paidSinceCheckout("pi_1", "pi_1")).toBe(false);
  expect(paidSinceCheckout("pi_1", "pi_2")).toBe(true);
});

test("the buy screen's note is per place, tells listeners once per new id", () => {
  const heard: string[] = [];
  const stop = paidPurchases.subscribe(() => heard.push(paidPurchases.last("place-a") ?? "none"));
  expect(paidPurchases.last("place-a")).toBeNull();
  paidPurchases.note("place-a", "pi_a1");
  paidPurchases.note("place-a", "pi_a1");
  paidPurchases.note("place-b", "pi_b1");
  expect(paidPurchases.last("place-a")).toBe("pi_a1");
  expect(paidPurchases.last("place-b")).toBe("pi_b1");
  expect(heard).toEqual(["pi_a1", "pi_a1"]);
  stop();
  paidPurchases.note("place-a", "pi_a2");
  expect(heard).toHaveLength(2);
  // A blank id is never a purchase.
  paidPurchases.note("place-c", "");
  expect(paidPurchases.last("place-c")).toBeNull();
});

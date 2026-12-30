// Money (MESITA-8186): the page never offers a payment the server did not
// price, and never shows one place's kept payment at another.
import { expect, it } from "vitest";
import { keptPurchase, premierView, sessionKept } from "./premier";

const PLACE = "00000000-0000-4000-8000-0000000000aa";

it("offers only what the server priced and says is for sale", () => {
  const pack = { tier: 1, days: 365, price_cents: 20000, available: true };
  expect(premierView({ packs: [pack] }).offer).toEqual({ cents: 20000, days: 365, available: true, code: null });
  expect(premierView({ packs: [{ ...pack, available: "true", code: "in_progress" }] }).offer?.available).toBe(false);
  for (const packs of [undefined, [], [{ ...pack, tier: 2 }], [{ ...pack, price_cents: "20000" }], [{ ...pack, price_cents: 0 }]]) {
    expect(premierView({ packs }).offer).toBeNull();
  }
});

it("reads a payment only in a state it knows", () => {
  expect(premierView({ purchase: { status: "granted", ends_at: "2027-12-30T00:00:00Z" } }).purchase).toEqual({ status: "granted", endsAt: "2027-12-30T00:00:00Z" });
  for (const purchase of [undefined, null, { status: "new" }]) expect(premierView({ purchase }).purchase).toBeNull();
});

it("finds the payment this browser kept for this place only", () => {
  const cookie = keptPurchase(PLACE, "cs_test_a1");
  expect(sessionKept(cookie, PLACE)).toBe("cs_test_a1");
  expect(sessionKept(cookie, PLACE.replace("aa", "ab"))).toBeNull();
  for (const broken of [undefined, "", PLACE, `${PLACE}.`, `${PLACE}.pi_1`, `${PLACE}.cs_1/../x`]) expect(sessionKept(broken, PLACE)).toBeNull();
});

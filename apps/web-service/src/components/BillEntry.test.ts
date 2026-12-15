// Money (MESITA-5830, Genesis Rule 4): the waiter's typing page prints every
// amount in the bill's own currency, never a guessed one.
import { describe, expect, it } from "vitest";
import { entryMoney } from "./BillEntry";

describe("the money on the waiter's typing page", () => {
  it("reads MX$ at a place that charges in pesos", () => {
    // The server sends the code in lowercase.
    expect(entryMoney("mxn", 100_000, 15_000)).toEqual({
      tip: "+ MX$150 tip",
      bill: "Tip on MX$1,000 · tap to change the bill",
      total: "MX$1,150",
    });
  });
  it("reads US$ at a place that charges in dollars", () => {
    expect(entryMoney("USD", 2_950, 0)).toEqual({
      tip: "No tip",
      bill: "Tip on US$29.50 · tap to change the bill",
      total: "US$29.50",
    });
  });
  it("prints no amount while the currency is not known", () => {
    expect(entryMoney(null, 100_000, 15_000)).toBeNull();
    expect(entryMoney("", 100_000, 15_000)).toBeNull();
  });
});

// Money (MESITA-5830, Genesis Rule 4): the waiter's tip step prints every
// amount in the bill's own currency, never a guessed one.
import { describe, expect, it } from "vitest";
import { entryMoney } from "./BillEntry";

describe("the money on the waiter's tip step", () => {
  it("reads MX$ at a place that charges in pesos", () => {
    // The server sends the code in lowercase.
    expect(entryMoney("mxn", 100_000, 15_000)).toEqual({
      line: "Bill MX$1,000 · Total MX$1,150",
      chips: ["MX$100", "MX$150", "MX$200"],
    });
  });
  it("reads US$ at a place that charges in dollars", () => {
    expect(entryMoney("USD", 2_950, 0)).toEqual({
      line: "Bill US$29.50 · Total US$29.50",
      chips: ["US$2.95", "US$4.43", "US$5.90"],
    });
  });
  it("prints no amount while the currency is not known", () => {
    expect(entryMoney(null, 100_000, 15_000)).toBeNull();
    expect(entryMoney("", 100_000, 15_000)).toBeNull();
  });
});

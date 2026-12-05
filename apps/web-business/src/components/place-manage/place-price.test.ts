import { describe, expect, it } from "vitest";
import { formatPlacePriceRange } from "./place-price";

// MESITA-5850: the price band names its currency in the one money format. A
// bare "$" at a dollar place reads as pesos in Mexico, which is a wrong price.
describe("The place price band names its currency", () => {
  it("reads US$, MX$ and CA$ before the amounts, never a bare $ and never MX after", () => {
    expect(formatPlacePriceRange(2, "USD")).toBe("US$200–300 per person");
    expect(formatPlacePriceRange(2, "MXN")).toBe("MX$200–300 per person");
    expect(formatPlacePriceRange(2, "CAD")).toBe("CA$200–300 per person");
    expect(formatPlacePriceRange(4, "EUR")).toBe("€500–800 per person");
    expect(formatPlacePriceRange(1, "usd")).toBe("US$100–200 per person");
    for (const code of ["USD", "MXN", "CAD", "EUR", "GBP", "COP", "XYZ", "nope", null, undefined]) {
      for (const level of [1, 2, 3, 4]) {
        const band = formatPlacePriceRange(level, code)!;
        expect(band, `${code} ${level}`).not.toMatch(/^\$/);
        expect(band, `${code} ${level}`).not.toMatch(/\dMX\b/);
      }
    }
  });

  it("a place row with no currency reads as pesos, the column's default", () => {
    expect(formatPlacePriceRange(3, null)).toBe("MX$300–500 per person");
    expect(formatPlacePriceRange(3, undefined)).toBe("MX$300–500 per person");
  });

  it("never prints an unknown currency code as a prefix by itself", () => {
    // A well-formed code with no symbol, and a code that is not one at all.
    expect(formatPlacePriceRange(2, "XYZ")).toBe("200–300 XYZ per person");
    expect(formatPlacePriceRange(2, "nope")).toBe("200–300 NOPE per person");
  });

  it("keeps the amounts of each level, and says nothing without a level", () => {
    expect([1, 2, 3, 4].map((l) => formatPlacePriceRange(l, "MXN"))).toEqual([
      "MX$100–200 per person",
      "MX$200–300 per person",
      "MX$300–500 per person",
      "MX$500–800 per person",
    ]);
    expect(formatPlacePriceRange(null, "USD")).toBeNull();
    expect(formatPlacePriceRange(0, "USD")).toBeNull();
    expect(formatPlacePriceRange(5, "USD")).toBeNull();
  });
});

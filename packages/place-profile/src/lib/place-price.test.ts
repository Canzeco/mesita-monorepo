// @vitest-environment node
import { describe, expect, it } from "vitest";
import { currencyPrefix } from "./money";
import { formatPlacePriceChip } from "./place-price";

// The place price names its currency in the one money format (MESITA-5615,
// Genesis Rule 4): a bare "$" reads as pesos or dollars, whichever the
// reader assumes.
describe("formatPlacePriceChip", () => {
  it("writes the currency first, whatever form the stored range has", () => {
    expect(formatPlacePriceChip({ priceRange: "MX$200" })).toBe("MX$200 per person");
    expect(formatPlacePriceChip({ priceRange: "$200–300MX" })).toBe("MX$200–300 per person");
    expect(formatPlacePriceChip({ priceRange: "$200-300 MX per person" })).toBe("MX$200-300 per person");
    expect(formatPlacePriceChip({ priceRange: "$20–30", currency: "USD" })).toBe("US$20–30 per person");
    expect(formatPlacePriceChip({ priceRange: "$200–300" })).toBe("MX$200–300 per person");
    expect(formatPlacePriceChip({ priceRange: "US$20–30", currency: "MXN" })).toBe("US$20–30 per person");
  });

  it("builds the range from the price level with the place's currency", () => {
    expect(formatPlacePriceChip({ priceLevel: 2 })).toBe("MX$200–300 per person");
    // Peso ranges are never printed under another currency's prefix.
    expect(formatPlacePriceChip({ priceLevel: 4, currency: "USD" })).toBe("$$$$");
  });

  it("gives the prefix an amount being typed reads with", () => {
    expect(currencyPrefix("mxn")).toBe("MX$");
    expect(currencyPrefix("usd")).toBe("US$");
  });
});

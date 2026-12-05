import { describe, expect, it } from "vitest";
import { money } from "./format";

// The console's one money format (MESITA-5829): no amount without its currency.
describe("money", () => {
  it("reads every amount with its currency, never a bare $", () => {
    expect(money(115000, "MXN")).toBe("MX$1,150");
    expect(money(2900, "usd")).toBe("US$29");
    expect(money(null, "MXN")).toBe("—");
  });

  it("prints a sub-cent provider cost as US$0.004", () => {
    expect(money(0.4, "USD", { digits: 3 })).toBe("US$0.004");
    expect(money(123456.7, "USD", { digits: 3 })).toBe("US$1,234.567");
    expect(money(-0.4, "USD", { digits: 3 })).toBe("-US$0.004");
  });

  it("names an unknown currency by its code", () => {
    for (const code of ["XYZ", "Q1"]) {
      for (const label of [money(1000, code), money(0.4, code, { digits: 3 })]) {
        expect(label).toContain(code);
        expect(label.startsWith("$")).toBe(false);
      }
    }
  });
});

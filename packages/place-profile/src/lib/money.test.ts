// MESITA-3304: a typed amount is money; a misread peso pays the wrong sum.
import { describe, expect, it } from "vitest";
import { amountText, clockTime, currencyPrefix, isZeroDecimalCurrency, moneyLabel, moneyParts, readAmount } from "./money";

describe("readAmount", () => {
  it("reads pesos and centavos on the digits", () => {
    expect(readAmount("170")).toBe(17000);
    expect(readAmount("170.5")).toBe(17050);
    expect(readAmount("170.50")).toBe(17050);
    expect(readAmount("1,234.05")).toBe(123405);
    expect(readAmount(" 0.10 ")).toBe(10);
    expect(readAmount("170.")).toBe(17000);
  });
  it("refuses what is not one amount", () => {
    for (const bad of ["", "0", "0.00", "-5", "1.234", "abc", "1e3", "12345678", ".5"]) {
      expect(readAmount(bad), bad).toBeNull();
    }
  });
  it("round-trips through the field's text", () => {
    for (const c of [1, 99, 100, 17050, 123405]) expect(readAmount(amountText(c))).toBe(c);
  });
});

// MESITA-5559 (Genesis Rule 4): one format, MX$1,150. The currency first,
// never a bare "$"; cents only when the amount has them.
describe("moneyLabel", () => {
  it("shows a whole amount without cents, the currency first", () => {
    expect(moneyLabel(115000, "mxn")).toBe("MX$1,150");
    expect(moneyLabel(2000, "mxn")).toBe("MX$20");
    expect(moneyLabel(0, "MXN")).toBe("MX$0");
    expect(moneyLabel(2900, "usd")).toBe("US$29");
    expect(moneyLabel(3475600, "mxn")).toBe("MX$34,756");
  });
  it("shows cents when the amount has them", () => {
    expect(moneyLabel(17050, "mxn")).toBe("MX$170.50");
    expect(moneyLabel(26005, "mxn")).toBe("MX$260.05");
    expect(moneyLabel(5, "usd")).toBe("US$0.05");
  });
  it("rounds a non-integer cent input to the cent", () => {
    expect(moneyLabel(17049.6, "mxn")).toBe("MX$170.50");
    expect(moneyLabel(199.4, "usd")).toBe("US$1.99");
    expect(moneyLabel(1999.6, "mxn")).toBe("MX$20");
  });
  it("puts the minus before the currency", () => {
    expect(moneyLabel(-115000, "mxn")).toBe("-MX$1,150");
    expect(moneyLabel(-250, "usd")).toBe("-US$2.50");
  });
  it("never prints a bare $ for any currency", () => {
    for (const code of ["mxn", "usd", "cad", "eur", "jpy", "clp", "gbp"]) {
      for (const cents of [0, 5, 100, 17050, 115000]) {
        expect(moneyLabel(cents, code), `${cents} ${code}`).not.toMatch(/^-?\$/);
      }
    }
    expect(moneyLabel(2000, "cad")).toBe("CA$20");
  });
  it("names an unknown currency by its code", () => {
    expect(moneyLabel(2000, "zz")).toMatch(/ZZ/);
  });
  it("never prints a function's source for a code that names an Object member (MESITA-5630)", () => {
    expect(moneyLabel(100, "constructor")).toBe("1 CONSTRUCTOR");
    expect(moneyLabel(100, "toString")).toBe("1 TOSTRING");
    expect(moneyLabel(100, "__proto__")).toBe("1 __PROTO__");
  });
});

// MESITA-5889: every currency reads right, and no screen cuts a symbol out of
// a label. Amounts are hundredths in every currency (MESITA-3923), yen too.
describe("zero-decimal currencies", () => {
  it("reads ¥1,000 from the ledger's 100000 and never shows yen cents", () => {
    expect(moneyLabel(100000, "JPY")).toBe("¥1,000");
    expect(moneyLabel(100050, "jpy")).toBe("¥1,001");
    expect(moneyLabel(5000000, "CLP")).toBe("CLP\u00a050,000");
    expect(moneyLabel(2000000, "krw")).toBe("₩20,000");
  });
  it("knows Stripe's list, and leaves out what Stripe still writes in hundredths", () => {
    for (const code of ["JPY", "clp", "KRW", "VND", "XOF"]) expect(isZeroDecimalCurrency(code), code).toBe(true);
    for (const code of ["MXN", "usd", "EUR", "ISK", "UGX", "", null, undefined, "constructor"]) expect(isZeroDecimalCurrency(code), String(code)).toBe(false);
  });
  it("leaves MXN and USD as they were", () => {
    expect(moneyLabel(115000, "MXN")).toBe("MX$1,150");
    expect(moneyLabel(17050, "MXN")).toBe("MX$170.50");
    expect(moneyLabel(2900, "USD")).toBe("US$29");
  });
});

describe("currencyPrefix and moneyParts", () => {
  it("gives the mark before the digits, from the one format's own pieces", () => {
    expect(currencyPrefix("mxn")).toBe("MX$");
    expect(currencyPrefix("usd")).toBe("US$");
    expect(currencyPrefix("cad")).toBe("CA$");
    expect(currencyPrefix("eur")).toBe("€");
    expect(currencyPrefix("jpy")).toBe("¥");
    expect(currencyPrefix("zz")).toBe("");
  });
  it("joins back into moneyLabel for every amount and currency", () => {
    for (const code of ["mxn", "usd", "cad", "eur", "jpy", "clp", "xyz", "zz", "constructor"]) {
      for (const cents of [0, 5, 100, -250, 17050, 115000]) {
        const p = moneyParts(cents, code);
        expect(`${p.sign}${p.prefix}${p.amount}${p.suffix}`, `${cents} ${code}`).toBe(moneyLabel(cents, code));
      }
    }
  });
  it("sets the amount apart from a code that follows it", () => {
    expect(moneyParts(100, "zz")).toEqual({ sign: "", prefix: "", amount: "1", suffix: " ZZ" });
    expect(moneyParts(-0.4, "usd", { digits: 3 })).toEqual({ sign: "-", prefix: "US$", amount: "0.004", suffix: "" });
  });
});

describe("clockTime", () => {
  it("prints HH:mm today and the date first on another day", () => {
    const now = new Date(2026, 10, 7, 15, 0);
    expect(clockTime(new Date(2026, 10, 7, 9, 4).toISOString(), now)).toBe("09:04");
    expect(clockTime(new Date(2026, 10, 6, 23, 59).toISOString(), now)).toBe("6 Nov · 23:59");
  });
});

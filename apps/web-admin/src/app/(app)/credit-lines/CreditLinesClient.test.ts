import { describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({
  decideCreditLine: vi.fn(),
  grantCreditLine: vi.fn(),
  listCreditLines: vi.fn(),
}));

import { answersOf, noteRefusal } from "./CreditLinesClient";

// The row reads what the request stored (MESITA-5648). A line sent without a
// questionnaire stores null, and a stored value of another shape must not
// crash the page Pato decides from.
describe("answersOf", () => {
  it("reads null, a non-array and an empty list as no answers", () => {
    expect(answersOf(null, "MXN")).toBeNull();
    expect(answersOf(undefined, "MXN")).toBeNull();
    expect(answersOf({ legal_name: "X" }, "MXN")).toBeNull();
    expect(answersOf([], "MXN")).toBeNull();
    expect(answersOf([null, "x", { key: "k" }], "MXN")).toBeNull();
  });

  it("reads each answer under the label it was asked with", () => {
    expect(answersOf([
      { key: "legal_name", label: "Legal name of the business", value: "Tacos SA", display: "Tacos SA" },
      { key: "monthly_sales", label: "Average monthly sales", value: "100k_500k", display: "MX$100,000 to MX$500,000" },
      { key: "issues_invoices", label: "Does the business issue invoices (CFDI)?", value: true, display: "Yes" },
    ], "MXN")).toEqual([
      { key: "legal_name", label: "Legal name of the business", answer: "Tacos SA" },
      { key: "monthly_sales", label: "Average monthly sales", answer: "MX$100,000 to MX$500,000" },
      { key: "issues_invoices", label: "Does the business issue invoices (CFDI)?", answer: "Yes" },
    ]);
  });

  it("shows the average bill with the line's currency", () => {
    const bill = { key: "average_bill", label: "Average bill per table", value: 1350, display: "1350" };
    expect(answersOf([bill], "MXN")?.[0].answer).toBe("MX$1,350");
    expect(answersOf([bill], "usd")?.[0].answer).toBe("US$1,350");
  });
});

// The Reject dialog asks for the reason before it sends (MESITA-5591): the
// server refuses a reject with no note (MESITA-5550), and the place reads it.
describe("noteRefusal", () => {
  it("refuses a reject with an empty or blank note", () => {
    expect(noteRefusal("reject", "")).toMatch(/reason/i);
    expect(noteRefusal("reject", "  \n\t ")).toMatch(/reason/i);
  });

  it("lets a reject with a note through", () => {
    expect(noteRefusal("reject", "Too new to judge.")).toBeNull();
  });

  it("asks nothing of an approve", () => {
    expect(noteRefusal("approve", "")).toBeNull();
  });

  it("keeps End as it was: a note, in its own words", () => {
    expect(noteRefusal("end", " ")).toBe("Write a note saying why the line ends.");
    expect(noteRefusal("end", "Paid off.")).toBeNull();
  });
});

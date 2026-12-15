import { describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({
  decideCreditLine: vi.fn(),
  grantCreditLine: vi.fn(),
  listCreditLines: vi.fn(),
}));

import { answersOf, decisionLog, earlierLines, logText, noteRefusal } from "./credit-lines-model";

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

// The decision log (MESITA-5690): the name on a decision is the one stored,
// and a line decided before names were kept must not read as decided by
// someone else, or crash the page.
describe("decisionLog", () => {
  const base = { fx_source: "ecb" as const, decided_at: "2026-12-04T21:10:00Z", decision_note: null, ended_at: null, end_note: null };

  it("has nothing for a pending request", () => {
    expect(decisionLog({ ...base, status: "pending", decided_at: null })).toEqual([]);
  });

  it("names who approved and, after it, who ended", () => {
    const log = decisionLog({
      ...base, status: "approved", decided_by_email: "pato@mesita.app",
      ended_at: "2026-12-06T18:00:00Z", end_note: "Paid off", ended_by_email: "ops@mesita.app",
    });
    expect(log.map((e) => [e.word, e.by, e.note])).toEqual([["Approved", "pato@mesita.app", null], ["Ended", "ops@mesita.app", "Paid off"]]);
    expect(logText(log[0])).toMatch(/^Approved by pato@mesita\.app, Dec 4, 2026, /);
  });

  it("shows what is stored for a line decided before the name was kept", () => {
    const [e] = decisionLog({ ...base, status: "rejected", decision_note: "Too soon" });
    expect(e).toEqual({ word: "Rejected", by: null, at: base.decided_at, note: "Too soon" });
    expect(logText(e)).toMatch(/^Rejected, Dec 4, 2026, /);
  });

  it("calls a granted line granted and a withdrawn request withdrawn", () => {
    expect(decisionLog({ ...base, status: "approved", fx_source: "manual" })[0].word).toBe("Granted");
    expect(decisionLog({ ...base, status: "withdrawn" })[0].word).toBe("Withdrawn");
  });
});

describe("earlierLines", () => {
  const line = (id: string, place_id: string, status: "pending" | "approved" | "rejected" | "withdrawn", signed_at: string) => ({ id, place_id, status, signed_at });
  const lines = [
    line("new", "p1", "pending", "2026-12-04T00:00:00Z"),
    line("second", "p1", "approved", "2026-11-02T00:00:00Z"),
    line("refused", "p1", "rejected", "2026-11-03T00:00:00Z"),
    line("first", "p1", "approved", "2026-10-01T00:00:00Z"),
    line("other", "p2", "approved", "2026-09-01T00:00:00Z"),
  ];

  it("lists the place's approved lines, oldest first, and no other place's", () => {
    expect(earlierLines(lines, lines[0]).map((l) => l.id)).toEqual(["first", "second"]);
  });

  it("is empty for a first request", () => {
    expect(earlierLines(lines, line("x", "p3", "pending", "2026-12-04T00:00:00Z"))).toEqual([]);
  });
});

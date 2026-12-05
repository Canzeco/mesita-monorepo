import { describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({
  decideCreditLine: vi.fn(),
  grantCreditLine: vi.fn(),
  listCreditLines: vi.fn(),
}));

import { noteRefusal } from "./CreditLinesClient";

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

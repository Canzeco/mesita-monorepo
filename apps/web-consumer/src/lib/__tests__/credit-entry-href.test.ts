// MESITA-6106: two reversals of one refund share a kind and a millisecond;
// the page address names the ledger row, so they never share an address.
import { describe, expect, it } from "vitest";
import { creditEntryHref } from "@/lib/routes/href";

describe("creditEntryHref", () => {
  const at = "2026-01-01T10:00:00.000Z";
  it("separates same-kind entries at one instant by id", () => {
    const a = creditEntryHref("p", { kind: "reversal", at, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
    const b = creditEntryHref("p", { kind: "reversal", at, id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
    expect(a).not.toBe(b);
  });
  it("falls back to kind and millisecond without an id", () => {
    expect(creditEntryHref("p", { kind: "bonus", at })).toContain(`bonus.${Date.parse(at)}`);
  });
});

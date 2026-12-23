import { describe, expect, it, vi } from "vitest";

vi.mock("./actions", () => ({
  decideCreditLine: vi.fn(),
  grantCreditLine: vi.fn(),
  listCreditLines: vi.fn(),
}));

import { approveBlock, asks, decideBody, decisionLog, earlierLines, kindOf, logText, noteRefusal } from "./credit-lines-model";
import type { AdminCreditLine } from "./actions";

// Money (MESITA-7407): a request names the new total, and Stripe never blocks an
// approval (the limit waits for it), while a changed currency does.
describe("what Pato approves", () => {
  it("reads the new total and the limit it grows from", () => {
    const l = { usd_cents: 1_000_000, raises_from_usd_cents: 100_000, local_cents: 16_200_000, currency: "MXN" };
    expect(asks(l)).toBe("US$1,000 → US$10,000");
    expect(asks({ ...l, raises_from_usd_cents: 0 })).toBe("US$10,000");
    expect(asks({ ...l, usd_cents: null })).toBe("MX$162,000");
  });
  it("lets an approval through before Stripe, never in another currency", () => {
    const l = { currency: "MXN", place_currency: "MXN", stripe_charging: false } as AdminCreditLine;
    expect(approveBlock(l)).toBeNull();
    expect(approveBlock({ ...l, place_currency: "USD" })).toMatch(/currency/);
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

// Money (MESITA-7725): Prepaid and Future Sales capacity are decided apart. A
// decision carries the kind of the list it was made on, so the server refuses
// a line of the other kind instead of approving it.
describe("the two lists", () => {
  it("sends each list's own kind with a decision", () => {
    expect(decideBody("l1", "approve", null, "standard")).toEqual({ line_id: "l1", action: "approve", note: null, kind: "standard" });
    expect(decideBody("l1", "reject", "Too soon", "special")).toEqual({ line_id: "l1", action: "reject", note: "Too soon", kind: "special" });
  });
  it("reads a line with no kind as standard", () => {
    expect(kindOf({})).toBe("standard");
    expect(kindOf({ kind: "special" })).toBe("special");
  });
  it("never lists a limit of the other kind before a request", () => {
    const line = (id: string, kind?: "standard" | "special") => ({ id, place_id: "p", status: "approved" as const, signed_at: "2026-12-01T00:00:00Z", kind });
    const lines = [line("std"), line("old"), line("spc", "special")];
    expect(earlierLines(lines, { id: "new", place_id: "p", kind: "special" }).map((x) => x.id)).toEqual(["spc"]);
    expect(earlierLines(lines, { id: "new", place_id: "p" }).map((x) => x.id)).toEqual(["old", "std"]);
  });
});

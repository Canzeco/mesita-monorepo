import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { VISIT_CANCEL_REASONS } from "@mesita/place-profile/lib/ticket-catalog";
import type { MonitorRow } from "@/lib/monitor";
import { VisitBreakdown } from "./VisitBreakdown";

// MESITA-5799: the visit modal shows the waiter, and on a cancelled visit the
// reason with the waiter's note under it. The note is the waiter's free text:
// it prints as text, never as markup.

const row = (payload: Record<string, unknown>): MonitorRow => ({
  id: "0b6f8a52-1c1d-4f0a-9c55-6f6f3a1f2e11",
  at: "2026-12-04T18:00:00Z",
  rank: 0,
  customer: "a".repeat(32),
  other_customer: null,
  guest: "Ana",
  other: null,
  currency: "MXN",
  payload,
  links: [],
});

const html = (r: MonitorRow) => renderToStaticMarkup(createElement(VisitBreakdown, { row: r }));

describe("A visit's modal", () => {
  it("shows a cancelled visit's waiter, reason and note, the note as text", () => {
    const out = html(
      row({
        status: "not_paid",
        ticket_status: "cancelled",
        cancel_reason: "wrong_amount",
        cancel_note: "<b>1,500</b> on the screen",
        waiter_name: "Beto",
        bill_cents: 150000,
        tip_cents: 0,
      }),
    );
    expect(out).toContain("Beto");
    expect(out).toContain(VISIT_CANCEL_REASONS.wrong_amount);
    expect(out).toContain("&lt;b&gt;1,500&lt;/b&gt; on the screen");
    expect(out).not.toContain("<b>");
    // The note sits under the reason.
    expect(out.indexOf(VISIT_CANCEL_REASONS.wrong_amount)).toBeLessThan(out.indexOf("&lt;b&gt;"));
  });

  it("names the waiter on a paid visit", () => {
    expect(html(row({ status: "paid", ticket_status: "completed", waiter_name: "Ana", bill_cents: 10000, tip_cents: 0 }))).toContain("Waiter");
  });

  it("draws a visit from before waiter codes with no waiter line and no error", () => {
    const out = html(row({ status: "paid", ticket_status: "completed", bill_cents: 10000, tip_cents: 0 }));
    expect(out).not.toContain("Waiter");
    expect(out).toContain("Total");
  });
});

import { describe, expect, it } from "vitest";
import { TICKET_CATALOG, VISIT_CANCEL_REASONS } from "@mesita/place-profile/lib/ticket-catalog";
import { cancelReason, creditLabel, payoutStatus, rowStatus, rowTicket, statusWorthShowing, type MonitorRow } from "@/lib/monitor";
import { MONITOR_COLUMNS } from "@/lib/monitor-columns";

const row = (payload: Record<string, unknown>, over: Partial<MonitorRow> = {}): MonitorRow => ({
  id: "0b6f8a52-1c1d-4f0a-9c55-6f6f3a1f2e11",
  at: "2026-12-04T18:00:00Z",
  rank: 0,
  customer: "a".repeat(32),
  other_customer: null,
  guest: "Ana",
  other: null,
  payload,
  links: [],
  ...over,
});

const statusColumn = (kind: "visits" | "vouchers" | "gifts") => MONITOR_COLUMNS[kind].find((c) => c.label === "Status")!;

describe("Monitor rows read the ticket status catalog", () => {
  it("says every catalog status of a visit, a voucher and a gift in the catalog's word and colour", () => {
    const kinds = { visits: "visit", vouchers: "voucher", gifts: "gift" } as const;
    for (const [kind, type] of Object.entries(kinds) as ["visits" | "vouchers" | "gifts", "visit" | "voucher" | "gift"][]) {
      for (const s of TICKET_CATALOG[type]) {
        // The stored status is a different word on purpose: only ticket_status is read.
        const r = row({ status: "paid", ticket_status: s.key });
        expect(rowTicket(kind, r), `${type}.${s.key}`).toEqual({ label: s.label, color: s.color });
        expect(rowStatus(kind, r)).toBe(s.label);
        expect(statusColumn(kind).text(r, "America/Mexico_City")).toBe(s.label);
        expect(statusColumn(kind).tone?.(r)).toBe(s.color);
      }
    }
  });

  it("shows a cancelled visit in red, with the catalog's reason", () => {
    const r = row({ status: "not_paid", ticket_status: "cancelled", cancel_reason: "waiter_cancelled", bill_cents: 50000 });
    expect(rowTicket("visits", r)).toEqual({ label: "Cancelled", color: "red" });
    expect(cancelReason(r)).toBe(VISIT_CANCEL_REASONS.waiter_cancelled);
    for (const [key, words] of Object.entries(VISIT_CANCEL_REASONS)) {
      expect(cancelReason(row({ ticket_status: "cancelled", cancel_reason: key }))).toBe(words);
    }
  });

  it("gives a visit that is not cancelled no reason", () => {
    expect(cancelReason(row({ status: "paid", ticket_status: "completed", cancel_reason: null }))).toBeNull();
    expect(cancelReason(row({ status: "paid", ticket_status: "completed" }))).toBeNull();
  });

  it("reads the same word for one status key on each ticket type that holds it", () => {
    expect(rowStatus("visits", row({ ticket_status: "completed" }))).toBe("Completed");
    expect(rowStatus("vouchers", row({ ticket_status: "completed" }))).toBe("Completed");
    expect(rowTicket("vouchers", row({ status: "paid", ticket_status: "paid_bonus_pending" }))).toEqual({ label: "Paid, bonus pending", color: "blue" });
    expect(rowTicket("vouchers", row({ status: "paid", ticket_status: "disputed" }))).toEqual({ label: "Disputed", color: "red" });
    expect(rowTicket("gifts", row({ status: "open", ticket_status: "sent" }))).toEqual({ label: "Sent", color: "amber" });
  });

  // MESITA-5643: a part refund is told apart from a whole one in the Status
  // word, on the screen and in the CSV (both read the column's text).
  it("says the part of a voucher refunded in part, and the bare word for a whole refund", () => {
    const part = row({ status: "partly_refunded", ticket_status: "refunded", amount_cents: 100000, refunded_cents: 20000, currency: "mxn" });
    const uncovered = row({ status: "needs_review", ticket_status: "refunded", amount_cents: 100000, refunded_cents: 20000, currency: "mxn" });
    const whole = row({ status: "refunded", ticket_status: "refunded", amount_cents: 100000, refunded_cents: 100000, currency: "mxn" });
    for (const r of [part, uncovered]) {
      expect(rowTicket("vouchers", r)).toEqual({ label: "Refunded MX$200 of MX$1,000", color: "grey" });
      expect(rowStatus("vouchers", r)).toBe("Refunded MX$200 of MX$1,000");
      expect(statusColumn("vouchers").text(r, "America/Mexico_City")).toBe("Refunded MX$200 of MX$1,000");
      expect(statusColumn("vouchers").tone?.(r)).toBe("grey");
    }
    expect(rowStatus("vouchers", whole)).toBe("Refunded");
    expect(statusColumn("vouchers").text(whole, "America/Mexico_City")).toBe("Refunded");
    // Only a Refunded voucher carries a part: a part refund the bank is still
    // deciding on reads Disputed, and no other ticket reads the amounts.
    expect(rowStatus("vouchers", row({ status: "partly_refunded", ticket_status: "disputed", amount_cents: 100000, refunded_cents: 20000 }))).toBe("Disputed");
    expect(rowStatus("visits", row({ ticket_status: "completed", amount_cents: 100000, refunded_cents: 20000 }))).toBe("Completed");
  });

  it("never shows a blank or a colour of its own for a status the catalog does not hold", () => {
    // A server from before MESITA-5544 sends no ticket_status.
    expect(rowTicket("vouchers", row({ status: "partly_refunded" }))).toEqual({ label: "Partly refunded", color: "grey" });
    expect(rowTicket("visits", row({ status: "paid", ticket_status: "some_new_status" }))).toEqual({ label: "Some new status", color: "grey" });
    expect(rowTicket("gifts", row({}))).toEqual({ label: "Unknown", color: "grey" });
    // A key of another ticket type is not this type's status.
    expect(rowTicket("gifts", row({ ticket_status: "in_progress" }))).toEqual({ label: "In progress", color: "grey" });
  });

  it("keeps a split visit's count as the cell's words", () => {
    const r = row({ status: "paid", ticket_status: "completed", split: true, shares: 3 });
    expect(statusColumn("visits").text(r, "America/Mexico_City")).toBe("Split · 3");
    expect(statusColumn("visits").tone?.(r)).toBe("green");
  });
});

describe("Monitor rows that are not tickets", () => {
  it("reads payments and payouts as before", () => {
    expect(rowTicket("payments", row({ status: "paid", ticket_status: "completed" }))).toBeNull();
    expect(rowTicket("credits", row({ kind: "spend" }))).toBeNull();
    expect(rowStatus("payments", row({ status: "partly_refunded" }))).toBe("Partly refunded");
    expect(rowStatus("payments", row({ status: "needs_review" }))).toBe("Needs review");
    expect(rowStatus("payments", row({ status: "opening" }))).toBe("Opening");
    expect(statusWorthShowing("payments", row({ status: "paid" }))).toBe(false);
    expect(statusWorthShowing("payments", row({ status: "refunded" }))).toBe(true);
    expect(payoutStatus("in_transit")).toBe("In transit");
    expect(payoutStatus("canceled")).toBe("Canceled");
    expect(payoutStatus("something_else")).toBe("Something else");
    expect(MONITOR_COLUMNS.payments.find((c) => c.label === "Status")!.tone).toBeUndefined();
  });

  it("names a gift on the credit ledger in the catalog's word", () => {
    expect(creditLabel(row({ kind: "gift_out", gift_status: "claimed" }, { other: "Luis" }))).toBe("Gift sent to Luis · Received");
    expect(creditLabel(row({ kind: "gift_out", gift_status: "taken_back" }, { other: "Luis" }))).toBe("Gift sent to Luis · Taken back");
    expect(creditLabel(row({ kind: "gift_out", gift_status: "open" }))).toBe("Gift link (open)");
    expect(creditLabel(row({ kind: "spend" }))).toBe("Spent on a visit");
  });
});

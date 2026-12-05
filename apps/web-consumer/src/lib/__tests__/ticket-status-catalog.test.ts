// Every status box on Tickets and Bookings is the catalog's (MESITA-5580):
// the server's `ticket_status` when it sends one, the catalog's own mapper on
// an answer from before it did. A wrong status here tells a guest a payment
// went through that did not, or that a table is booked that is not, so the
// two paths are pinned; the words and colours themselves are pinned once, in
// packages/place-profile/src/lib/ticket-catalog.test.ts.
import { describe, expect, it } from "vitest";

import { reservationStatus } from "@/lib/reservation-status";
import { visitStatus, visitStepNote, voucherStatus } from "@/lib/ticket-rows";

const NOW = Date.parse("2026-12-04T18:00:00Z");
const AHEAD = "2026-12-05T02:00:00Z";
const HOUR = 3600_000;

describe("a reservation's status", () => {
  const row = (x: { state: string; ticket_status?: string | null; attempts_state?: string | null; reserved_at?: string }) => ({
    reserved_at: AHEAD,
    ...x,
  });

  it("reads Calling while the call is on the line and Pending while it waits", () => {
    expect(reservationStatus(row({ state: "pending", ticket_status: "calling", attempts_state: "running" }), NOW)).toEqual({
      key: "calling",
      label: "Calling",
      tone: "blue",
    });
    expect(reservationStatus(row({ state: "pending", ticket_status: "pending", attempts_state: "scheduled" }), NOW)).toEqual({
      key: "pending",
      label: "Pending",
      tone: "amber",
    });
  });

  it("an older answer with no ticket_status is read by the catalog's mapper", () => {
    expect(reservationStatus(row({ state: "pending", attempts_state: "running" }), NOW).key).toBe("calling");
    expect(reservationStatus(row({ state: "pending" }), NOW).key).toBe("pending");
    expect(reservationStatus(row({ state: "confirmed" }), NOW).key).toBe("confirmed");
    expect(reservationStatus(row({ state: "unreachable" }), NOW).key).toBe("expired");
    expect(reservationStatus(row({ state: "cancelled" }), NOW).tone).toBe("grey");
  });

  it("a declined table is red", () => {
    expect(reservationStatus(row({ state: "declined", ticket_status: "declined" }), NOW)).toEqual({
      key: "declined",
      label: "Declined",
      tone: "red",
    });
  });

  it("the clock ends a ticket the list still holds, and never reopens one", () => {
    const at = new Date(NOW - 5 * HOUR).toISOString();
    // Read while it was still ahead; its time has come since.
    expect(reservationStatus(row({ state: "pending", ticket_status: "pending", reserved_at: at }), NOW).key).toBe("expired");
    expect(reservationStatus(row({ state: "confirmed", ticket_status: "confirmed", reserved_at: at }), NOW).key).toBe("completed");
    // Still at the table an hour after its time.
    const soon = new Date(NOW - HOUR).toISOString();
    expect(reservationStatus(row({ state: "confirmed", ticket_status: "confirmed", reserved_at: soon }), NOW).key).toBe("confirmed");
    // The server's final answer stands whatever the row beside it says.
    expect(reservationStatus(row({ state: "pending", ticket_status: "cancelled" }), NOW).key).toBe("cancelled");
  });
});

describe("a visit's status", () => {
  it("takes the server's ticket_status", () => {
    expect(visitStatus({ ticket_status: "completed" })).toEqual({ key: "completed", label: "Completed", tone: "green" });
    expect(visitStatus({ ticket_status: "cancelled" })).toEqual({ key: "cancelled", label: "Cancelled", tone: "red" });
  });

  // MESITA-5804: one vocabulary. The older tab word is never read, so a read
  // that still carries it, or carries none, wears the same status.
  it("never reads the older tab word in status", () => {
    expect(visitStatus({ status: "paying", ticket_status: "completed" } as { ticket_status: string }).key).toBe("completed");
    expect(visitStatus({ status: "paid", ticket_status: "in_progress" } as { ticket_status: string }).key).toBe("in_progress");
  });

  it("a read without ticket_status is read from the handshake step, never blank", () => {
    expect(visitStatus({ state: "paid" }).key).toBe("completed");
    expect(visitStatus({ state: "accepted" }).key).toBe("in_progress");
    expect(visitStatus({ state: "sent" }).key).toBe("in_progress");
    expect(visitStatus({ state: "expired" })).toEqual({ key: "cancelled", label: "Cancelled", tone: "red" });
    expect(visitStatus({ state: "something_new" }).label).not.toBe("");
    expect(visitStatus({}).label).not.toBe("");
  });
});

describe("a visit's step note", () => {
  it("says the handshake step under In progress, and nothing for an accepted bill", () => {
    expect(visitStepNote("open")).toBe("Waiting for the bill.");
    expect(visitStepNote("sent")).toBe("Not paid yet.");
    expect(visitStepNote("declined")).toBe("Not paid yet.");
    expect(visitStepNote("accepted")).toBeNull();
    expect(visitStepNote(undefined)).toBeNull();
  });
});

describe("a voucher's status", () => {
  const plain = { refunded: false, paying: false };

  it("takes the server's ticket_status: a failed or disputed purchase is red", () => {
    expect(voucherStatus({ ...plain, ticket_status: "failed" }, NOW)).toEqual({ key: "failed", label: "Failed", tone: "red" });
    expect(voucherStatus({ ...plain, ticket_status: "disputed" }, NOW).tone).toBe("red");
    expect(voucherStatus({ ...plain, ticket_status: "completed" }, NOW).tone).toBe("green");
  });

  it("an older answer is read from the wallet lines", () => {
    expect(voucherStatus({ ...plain, paying: true }, NOW).key).toBe("processing");
    expect(voucherStatus({ ...plain, refunded: true }, NOW).key).toBe("refunded");
    expect(voucherStatus({ ...plain, bonus: { pending: true, available_at: AHEAD } }, NOW).key).toBe("paid_bonus_pending");
    // The line says the bonus is still on hold even when this phone's clock is past its time.
    expect(voucherStatus({ ...plain, bonus: { pending: true, available_at: "2026-01-01T00:00:00Z" } }, NOW).key).toBe("paid_bonus_pending");
    expect(voucherStatus({ ...plain, bonus: { pending: false, available_at: AHEAD } }, NOW).key).toBe("completed");
    expect(voucherStatus(plain, NOW).key).toBe("completed");
  });

  it("a gift's status on a voucher line is not a voucher's: the line is read instead", () => {
    expect(voucherStatus({ ...plain, ticket_status: "received" }, NOW).key).toBe("completed");
  });
});

// The ticket status catalog (MESITA-5538): every value a ticket table can
// store today reads as exactly one catalog status, and nothing leaves a
// final status. The backend will refuse moves by this table (F9), so a hole
// here is a voucher or a bill stuck on the wrong word.

import { describe, expect, it } from "vitest";
import {
  bidTicketStatus,
  canMove,
  giftTicketStatus,
  LOST_DISPUTE_STATUS,
  OPEN_DISPUTE_STATUSES,
  reservationTicketStatus,
  STATUS_COLORS,
  STORED_STATUSES,
  TICKET_CATALOG,
  TICKET_TYPES,
  ticketStatus,
  ticketStatuses,
  visitCancelReason,
  visitTicketStatus,
  voucherRefundedLabel,
  voucherTicketStatus,
  type TicketType,
} from "./ticket-catalog";

const NOW = Date.parse("2026-12-04T18:00:00Z");
const hours = (n: number) => new Date(NOW + n * 3600_000).toISOString();

const keysOf = (type: TicketType) => ticketStatuses(type).map((s) => s.key);

describe("the catalog", () => {
  it("holds the four tickets, the gift and the reservation", () => {
    expect(Object.keys(TICKET_CATALOG)).toEqual([...TICKET_TYPES]);
    expect([...TICKET_TYPES]).toEqual(["reservation", "visit", "voucher", "gift", "bid", "refund"]);
  });

  it("gives every status one key, one of the five colours, and moves inside its own type", () => {
    for (const type of TICKET_TYPES) {
      const keys = keysOf(type);
      expect(new Set(keys).size, type).toBe(keys.length);
      for (const s of ticketStatuses(type)) {
        expect(STATUS_COLORS, `${type}.${s.key}`).toContain(s.color);
        expect(s.label.trim(), `${type}.${s.key}`).not.toBe("");
        expect(s.to, `${type}.${s.key}`).not.toContain(s.key);
        for (const to of s.to) expect(keys, `${type}.${s.key} → ${to}`).toContain(to);
      }
    }
  });

  it("calls a status final exactly when nothing leaves it, and every type but a refund can end", () => {
    for (const type of TICKET_TYPES) {
      for (const s of ticketStatuses(type)) expect(s.final, `${type}.${s.key}`).toBe(s.to.length === 0);
      // A bank can send a paid refund back.
      expect(ticketStatuses(type).some((s) => s.final), type).toBe(type !== "refund");
    }
  });
});

describe("canMove", () => {
  it("refuses every move out of a final status", () => {
    let finals = 0;
    for (const type of TICKET_TYPES) {
      for (const from of ticketStatuses(type).filter((s) => s.final)) {
        finals++;
        for (const to of keysOf(type)) expect(canMove(type, from.key, to), `${type}: ${from.key} → ${to}`).toBe(false);
      }
    }
    // Declined, Cancelled, Expired, Completed · Completed, Cancelled · Failed, Refunded · Received, Taken back
    // · Completed, Expired, Cancelled, Failed, Taken by another place.
    expect(finals).toBe(15);
  });

  it("allows the moves the flows make and no others", () => {
    expect(canMove("reservation", "pending", "calling")).toBe(true);
    expect(canMove("reservation", "calling", "pending")).toBe(true);
    expect(canMove("reservation", "confirmed", "completed")).toBe(true);
    expect(canMove("reservation", "pending", "completed")).toBe(false);
    expect(canMove("visit", "in_progress", "completed")).toBe(true);
    expect(canMove("visit", "in_progress", "cancelled")).toBe(true);
    expect(canMove("visit", "completed", "cancelled")).toBe(false);
    expect(canMove("visit", "cancelled", "in_progress")).toBe(false);
    expect(canMove("voucher", "processing", "paid_bonus_pending")).toBe(true);
    expect(canMove("voucher", "processing", "refunded")).toBe(false);
    // A paid voucher can still be disputed or refunded; a failed one never pays.
    expect(canMove("voucher", "completed", "disputed")).toBe(true);
    expect(canMove("voucher", "completed", "refunded")).toBe(true);
    expect(canMove("voucher", "disputed", "completed")).toBe(true);
    expect(canMove("voucher", "failed", "completed")).toBe(false);
    expect(canMove("voucher", "refunded", "completed")).toBe(false);
    expect(canMove("gift", "sent", "received")).toBe(true);
    expect(canMove("gift", "received", "taken_back")).toBe(false);
    expect(canMove("gift", "taken_back", "received")).toBe(false);
  });

  it("refuses a status the catalog does not hold, and a status to itself", () => {
    expect(canMove("visit", "paid", "completed")).toBe(false);
    expect(canMove("visit", "in_progress", "paid")).toBe(false);
    expect(canMove("voucher", "processing", "processing")).toBe(false);
    // A key of another type is not a status of this one.
    expect(canMove("gift", "sent", "completed")).toBe(false);
  });
});

// Every value each status column can hold (its CHECK or enum, read from
// production on 2026-12-04) with the catalog status it reads as.
describe("today's stored values", () => {
  it("reads every reservations.status", () => {
    const soon = { reserved_at: hours(24) };
    const want: Record<(typeof STORED_STATUSES.reservation)[number], string> = {
      pending: "pending",
      confirmed: "confirmed",
      declined: "declined",
      cancelled: "cancelled",
      unreachable: "cancelled",
      unresolved: "expired",
    };
    for (const status of STORED_STATUSES.reservation) {
      expect(reservationTicketStatus({ status, ...soon }, NOW), status).toBe(want[status]);
    }
    expect(Object.keys(want).sort()).toEqual([...STORED_STATUSES.reservation].sort());
  });

  it("tells Calling from Pending by the call on the line, for every attempt state", () => {
    const want: Record<string, string> = {
      idle: "pending",
      running: "calling",
      scheduled: "pending",
      answered: "pending",
      error: "pending",
      exhausted: "pending",
      cancelled: "pending",
    };
    for (const [attempts_state, status] of Object.entries(want)) {
      expect(reservationTicketStatus({ status: "pending", attempts_state, reserved_at: hours(24) }, NOW), attempts_state).toBe(status);
    }
    expect(reservationTicketStatus({ status: "pending", attempts_state: null, reserved_at: hours(24) }, NOW)).toBe("pending");
    // Only a pending reservation is ever Calling.
    expect(reservationTicketStatus({ status: "confirmed", attempts_state: "running", reserved_at: hours(24) }, NOW)).toBe("confirmed");
  });

  it("ends a reservation by its time: Expired with no table, Completed four hours after a confirmed one", () => {
    expect(reservationTicketStatus({ status: "pending", attempts_state: "running", reserved_at: hours(-1) }, NOW)).toBe("expired");
    expect(reservationTicketStatus({ status: "confirmed", reserved_at: hours(-3) }, NOW)).toBe("confirmed");
    expect(reservationTicketStatus({ status: "confirmed", reserved_at: hours(-5) }, NOW)).toBe("completed");
    // A time that cannot be read ends nothing.
    expect(reservationTicketStatus({ status: "confirmed", reserved_at: "" }, NOW)).toBe("confirmed");
    // A cancelled table stays Cancelled after its time.
    expect(reservationTicketStatus({ status: "cancelled", reserved_at: hours(-48) }, NOW)).toBe("cancelled");
  });

  it("keeps an open counter-offer Pending until its deadline, never past it, never ending a ticket early (MESITA-5917)", () => {
    const offer = { status: "pending", attempts_state: "answered", reserved_at: hours(-0.5), pending_until: hours(1) };
    expect(reservationTicketStatus(offer, NOW)).toBe("pending");
    expect(reservationTicketStatus({ ...offer, pending_until: hours(-0.1) }, NOW)).toBe("expired");
    // No offer: Expired at its own time, as before.
    expect(reservationTicketStatus({ ...offer, pending_until: null }, NOW)).toBe("expired");
    // An earlier line never ends a ticket before its time.
    expect(reservationTicketStatus({ ...offer, reserved_at: hours(2), pending_until: hours(-1) }, NOW)).toBe("pending");
    // It means nothing on a ticket that is no longer pending.
    expect(reservationTicketStatus({ ...offer, status: "unresolved" }, NOW)).toBe("expired");
  });

  it("reads every pay_bills.status, and gives each Cancelled visit one reason", () => {
    const want: Record<(typeof STORED_STATUSES.visit)[number], string> = {
      open: "in_progress",
      sent: "in_progress",
      accepted: "in_progress",
      declined: "in_progress",
      paid: "completed",
      cancelled: "cancelled",
      expired: "cancelled",
    };
    for (const status of STORED_STATUSES.visit) {
      expect(visitTicketStatus({ status }), status).toBe(want[status]);
      // Only a Cancelled visit carries a reason.
      expect(visitCancelReason({ status, ended_by: "guest" }) !== null, status).toBe(want[status] === "cancelled");
    }
    expect(Object.keys(want).sort()).toEqual([...STORED_STATUSES.visit].sort());

    expect(visitCancelReason({ status: "cancelled", ended_by: "guest", not_mine: true })).toBe("not_my_bill");
    expect(visitCancelReason({ status: "cancelled", ended_by: "guest", not_mine: false })).toBe("guest_cancelled");
    expect(visitCancelReason({ status: "cancelled", ended_by: "waiter" })).toBe("waiter_cancelled");
    expect(visitCancelReason({ status: "cancelled", ended_by: "timer" })).toBe("timed_out");
    expect(visitCancelReason({ status: "expired", ended_by: "timer" })).toBe("timed_out");
    expect(visitCancelReason({ status: "expired" })).toBe("timed_out");
    expect(visitCancelReason({ status: "cancelled", left_by: "guest" })).toBe("guest_disconnected");
    expect(visitCancelReason({ status: "cancelled", left_by: "waiter" })).toBe("waiter_disconnected");
    // Rows from before a bill recorded who ended it (two in production).
    expect(visitCancelReason({ status: "cancelled", ended_by: null, left_by: null, not_mine: false })).toBe("closed");
    // MESITA-5702: the stored reason wins; only a Cancelled visit carries it.
    expect(visitCancelReason({ status: "cancelled", ended_by: "waiter", cancel_reason: "wrong_amount" })).toBe("wrong_amount");
    expect(visitCancelReason({ status: "paid", cancel_reason: "wrong_amount" })).toBeNull();
    expect(visitCancelReason({ status: "cancelled", ended_by: "waiter", cancel_reason: "no_such_key" })).toBe("waiter_cancelled");
  });

  it("reads every wallet_purchases.status", () => {
    const paid = { paid_at: hours(-24) };
    const want: Record<(typeof STORED_STATUSES.voucher)[number], string> = {
      opening: "processing",
      open: "processing",
      paid: "completed",
      failed: "failed",
      expired: "failed",
      refunded: "refunded",
      partly_refunded: "refunded",
      needs_review: "refunded",
    };
    for (const status of STORED_STATUSES.voucher) {
      const row = status === "opening" || status === "open" || status === "failed" || status === "expired" ? { status } : { status, ...paid };
      expect(voucherTicketStatus(row, NOW), status).toBe(want[status]);
    }
    expect(Object.keys(want).sort()).toEqual([...STORED_STATUSES.voucher].sort());
    // The settle gave up on a payment nobody confirmed: still waiting, nothing issued.
    expect(voucherTicketStatus({ status: "needs_review", paid_at: null }, NOW)).toBe("processing");
  });

  it("holds a paid voucher on its bonus until the bonus lands", () => {
    expect(voucherTicketStatus({ status: "paid", bonus_available_at: hours(3) }, NOW)).toBe("paid_bonus_pending");
    expect(voucherTicketStatus({ status: "paid", bonus_available_at: hours(-1) }, NOW)).toBe("completed");
    expect(voucherTicketStatus({ status: "paid", bonus_available_at: null }, NOW)).toBe("completed");
  });

  it("reads a paid voucher as Disputed until the dispute is over, for every dispute status", () => {
    const want: Record<string, string> = {
      warning_needs_response: "disputed",
      warning_under_review: "disputed",
      needs_response: "disputed",
      under_review: "disputed",
      warning_closed: "completed",
      charge_refunded: "completed",
      won: "completed",
      // The bank took the money and the credit is still with the guest.
      lost: "disputed",
    };
    for (const [dispute_status, status] of Object.entries(want)) {
      expect(voucherTicketStatus({ status: "paid", dispute_status }, NOW), dispute_status).toBe(status);
    }
    expect(Object.keys(want).filter((d) => want[d] === "disputed").sort()).toEqual([...OPEN_DISPUTE_STATUSES, LOST_DISPUTE_STATUS].sort());
    // An open dispute outranks the bonus clock.
    expect(voucherTicketStatus({ status: "paid", dispute_status: "needs_response", bonus_available_at: hours(3) }, NOW)).toBe("disputed");
  });

  // MESITA-5643, money: the bank ruled against the place and the reversal is
  // not written (the refund RPC threw, or the charge matched no purchase).
  // The stored status is still `paid`; the word must not say the sale stands.
  it("never reads a paid voucher with a lost dispute as Completed or Paid, bonus pending", () => {
    for (const bonus_available_at of [null, hours(-1), hours(3)]) {
      const read = voucherTicketStatus({ status: "paid", paid_at: hours(-24), dispute_status: "lost", bonus_available_at }, NOW);
      expect(read, String(bonus_available_at)).toBe("disputed");
    }
    // The reversal written: the row left `paid` and reads Refunded.
    for (const status of ["refunded", "partly_refunded", "needs_review"]) {
      expect(voucherTicketStatus({ status, paid_at: hours(-24), dispute_status: "lost" }, NOW), status).toBe("refunded");
    }
  });

  it("reads a part refunded voucher as Disputed while the bank decides on the rest", () => {
    for (const dispute_status of OPEN_DISPUTE_STATUSES) {
      expect(voucherTicketStatus({ status: "needs_review", paid_at: hours(-24), dispute_status }, NOW), dispute_status).toBe("disputed");
      expect(voucherTicketStatus({ status: "partly_refunded", paid_at: hours(-24), dispute_status }, NOW), dispute_status).toBe("disputed");
    }
    // The bank decided, or the inquiry closed: the refund reads again.
    for (const dispute_status of ["won", "warning_closed", "charge_refunded", "lost"]) {
      expect(voucherTicketStatus({ status: "needs_review", paid_at: hours(-24), dispute_status }, NOW), dispute_status).toBe("refunded");
      expect(voucherTicketStatus({ status: "partly_refunded", paid_at: hours(-24), dispute_status }, NOW), dispute_status).toBe("refunded");
    }
    // Never paid: nothing to dispute, still waiting. A whole refund: nothing left to contest.
    expect(voucherTicketStatus({ status: "needs_review", paid_at: null, dispute_status: "needs_response" }, NOW)).toBe("processing");
    expect(voucherTicketStatus({ status: "refunded", paid_at: hours(-24), dispute_status: "needs_response" }, NOW)).toBe("refunded");
  });

  it("says the part of a part refund, never the bare word", () => {
    const money = (cents: number) => `MX$${(cents / 100).toLocaleString("en-US")}`;
    expect(voucherRefundedLabel({ amount_cents: 100000, refunded_cents: 20000 }, money)).toBe("Refunded MX$200 of MX$1,000");
    expect(voucherRefundedLabel({ amount_cents: 100000, refunded_cents: 99999 }, money)).toBe("Refunded MX$999.99 of MX$1,000");
    expect(voucherRefundedLabel({ amount_cents: 100000, refunded_cents: 100000 }, money)).toBe("Refunded");
    // A row that does not say how much went back keeps the catalog's word.
    expect(voucherRefundedLabel({ amount_cents: 100000, refunded_cents: 0 }, money)).toBe("Refunded");
    expect(voucherRefundedLabel({ amount_cents: 100000 }, money)).toBe("Refunded");
    expect(voucherRefundedLabel({}, money)).toBe("Refunded");
    expect(ticketStatus("voucher", "refunded")?.label).toBe("Refunded");
  });

  it("reads every wallet_gifts.status", () => {
    const want: Record<(typeof STORED_STATUSES.gift)[number], string> = {
      open: "sent",
      claimed: "received",
      taken_back: "taken_back",
    };
    for (const status of STORED_STATUSES.gift) expect(giftTicketStatus({ status }), status).toBe(want[status]);
    expect(Object.keys(want).sort()).toEqual([...STORED_STATUSES.gift].sort());
  });

  it("reads every wallet_bids.status, for the guest and for a place (MESITA-6542)", () => {
    const mine = "place-a";
    const base = { expires_at: hours(1), accepted_place_id: mine, bonus_available_at: hours(2) };
    const want: Record<(typeof STORED_STATUSES.bid)[number], string> = {
      live: "live",
      accepting: "live",
      accepted: "paid_bonus_pending",
      expired: "expired",
      cancelled: "cancelled",
      failed: "failed",
    };
    for (const status of STORED_STATUSES.bid) expect(bidTicketStatus({ ...base, status }, NOW), status).toBe(want[status]);
    expect(Object.keys(want).sort()).toEqual([...STORED_STATUSES.bid].sort());
    // The winning place reads what the guest reads; every other place reads Taken.
    expect(bidTicketStatus({ ...base, status: "accepted", viewer_place_id: mine }, NOW)).toBe("paid_bonus_pending");
    expect(bidTicketStatus({ ...base, status: "accepted", viewer_place_id: "place-b" }, NOW)).toBe("taken");
    expect(bidTicketStatus({ ...base, status: "accepting", viewer_place_id: "place-b" }, NOW)).toBe("taken");
    // The bonus landed; a live bid past its time is Expired before the cron writes it.
    expect(bidTicketStatus({ ...base, status: "accepted", bonus_available_at: hours(-1) }, NOW)).toBe("completed");
    expect(bidTicketStatus({ ...base, status: "live", expires_at: hours(-1) }, NOW)).toBe("expired");
    expect(ticketStatus("bid", "taken")?.label).toBe("Taken by another place");
  });

  it("reads a won bid's purchase as the voucher does: Refunded or Disputed (MESITA-6766)", () => {
    const mine = "place-a";
    const won = { status: "accepted", expires_at: hours(-1), accepted_place_id: mine, bonus_available_at: hours(-1), purchase_paid_at: hours(-2) };
    expect(bidTicketStatus({ ...won, purchase_status: "paid" }, NOW)).toBe("completed");
    expect(bidTicketStatus({ ...won, purchase_status: "refunded" }, NOW)).toBe("refunded");
    expect(bidTicketStatus({ ...won, purchase_status: "partly_refunded" }, NOW)).toBe("refunded");
    expect(bidTicketStatus({ ...won, purchase_status: "needs_review" }, NOW)).toBe("refunded");
    expect(bidTicketStatus({ ...won, purchase_status: "paid", purchase_dispute_status: "needs_response" }, NOW)).toBe("disputed");
    expect(bidTicketStatus({ ...won, purchase_status: "paid", purchase_dispute_status: "lost" }, NOW)).toBe("disputed");
    expect(bidTicketStatus({ ...won, purchase_status: "paid", purchase_dispute_status: "won" }, NOW)).toBe("completed");
    // A whole refund outranks a dispute; the place reads what the guest reads, every other place Taken.
    expect(bidTicketStatus({ ...won, purchase_status: "refunded", purchase_dispute_status: "under_review" }, NOW)).toBe("refunded");
    expect(bidTicketStatus({ ...won, purchase_status: "refunded", viewer_place_id: mine }, NOW)).toBe("refunded");
    expect(bidTicketStatus({ ...won, purchase_status: "refunded", viewer_place_id: "place-b" }, NOW)).toBe("taken");
    expect(ticketStatus("bid", "refunded")).toMatchObject({ label: "Refunded", color: "grey", final: true });
    expect(ticketStatus("bid", "disputed")).toMatchObject({ label: "Disputed", color: "red", final: false });
    expect(canMove("bid", "completed", "refunded")).toBe(true);
  });

  it("maps into the catalog only, and answers null for a value no table holds", () => {
    const mapped: Record<TicketType, (status: string) => string | null> = {
      reservation: (status) => reservationTicketStatus({ status, reserved_at: hours(24) }, NOW),
      visit: (status) => visitTicketStatus({ status }),
      voucher: (status) => voucherTicketStatus({ status }, NOW),
      gift: (status) => giftTicketStatus({ status }),
      bid: (status) => bidTicketStatus({ status, expires_at: hours(1) }, NOW),
      // Stores no status: the server works it out (refundState).
      refund: () => null,
    };
    for (const type of TICKET_TYPES) {
      for (const stored of STORED_STATUSES[type]) {
        const key = mapped[type](stored);
        expect(key, `${type}.${stored}`).not.toBeNull();
        expect(ticketStatus(type, key!), `${type}.${stored} → ${key}`).not.toBeNull();
      }
      expect(mapped[type]("nonsense"), type).toBeNull();
    }
    // The old visit words a list still sends are not stored values.
    expect(visitTicketStatus({ status: "waiting_bill" })).toBeNull();
    expect(visitCancelReason({ status: "not_paid", ended_by: "guest" })).toBeNull();
  });
});

// The rows production held on 2026-12-04 (SELECT DISTINCT over the four
// tables), each with the status its ticket reads.
describe("the rows in production", () => {
  it("reads each as one catalog status", () => {
    const past = hours(-72);
    expect(reservationTicketStatus({ status: "cancelled", attempts_state: "cancelled", reserved_at: past }, NOW)).toBe("cancelled");
    expect(reservationTicketStatus({ status: "confirmed", attempts_state: "answered", reserved_at: past }, NOW)).toBe("completed");
    expect(reservationTicketStatus({ status: "unresolved", attempts_state: "answered", reserved_at: past }, NOW)).toBe("expired");
    expect(reservationTicketStatus({ status: "unresolved", attempts_state: "exhausted", reserved_at: past }, NOW)).toBe("expired");

    expect(visitTicketStatus({ status: "paid" })).toBe("completed");
    expect(visitTicketStatus({ status: "cancelled" })).toBe("cancelled");
    expect(visitTicketStatus({ status: "expired" })).toBe("cancelled");

    expect(voucherTicketStatus({ status: "paid", paid_at: past, bonus_available_at: past }, NOW)).toBe("completed");
    expect(voucherTicketStatus({ status: "failed" }, NOW)).toBe("failed");
    expect(voucherTicketStatus({ status: "refunded", paid_at: past }, NOW)).toBe("refunded");

    expect(giftTicketStatus({ status: "open" })).toBe("sent");
    expect(giftTicketStatus({ status: "taken_back" })).toBe("taken_back");
  });
});

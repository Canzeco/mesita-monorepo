import { partRefund, proofPhase, proofWatches } from "./proof";

const PAID = "2026-12-07T12:00:00Z";

describe("a payment proof's phase (the server's status, never guessed)", () => {
  it("reads an open payment as confirming and a closed one as not paid", () => {
    expect(proofPhase({ status: "open", paidAt: null })).toBe("confirming");
    expect(proofPhase({ status: "opening", paidAt: null })).toBe("confirming");
    expect(proofPhase({ status: "expired", paidAt: null })).toBe("closed");
    expect(proofPhase({ status: "failed", paidAt: PAID })).toBe("closed");
  });

  it("shows paid only with a paid time, and never for a status it does not know", () => {
    expect(proofPhase({ status: "paid", paidAt: PAID })).toBe("paid");
    expect(proofPhase({ status: "partly_refunded", paidAt: PAID })).toBe("paid");
    expect(proofPhase({ status: "paid", paidAt: null })).toBe("unknown");
    expect(proofPhase({ status: "refunded", paidAt: PAID })).toBe("refunded");
    expect(proofPhase({ status: "needs_review", paidAt: PAID })).toBe("review");
  });

  it("keeps reading until staff saw it or it ended", () => {
    expect(proofWatches({ status: "paid", paidAt: PAID, seenAt: null })).toBe(true);
    expect(proofWatches({ status: "paid", paidAt: PAID, seenAt: PAID })).toBe(false);
    expect(proofWatches({ status: "open", paidAt: null, seenAt: null })).toBe(true);
    expect(proofWatches({ status: "refunded", paidAt: PAID, seenAt: null })).toBe(false);
    expect(proofWatches({ status: "expired", paidAt: null, seenAt: null })).toBe(false);
  });

  it("names a partial refund only from the server's cents", () => {
    expect(partRefund({ status: "partly_refunded", refundedCents: 500 })).toEqual({ cents: 500 });
    expect(partRefund({ status: "partly_refunded", refundedCents: 0 })).toEqual({ cents: null });
    expect(partRefund({ status: "paid", refundedCents: 500 })).toBeNull();
  });
});

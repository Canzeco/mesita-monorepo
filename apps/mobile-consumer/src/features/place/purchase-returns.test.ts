// MESITA-6289: money. The two place purchases' way back from Stripe
// Checkout (paid Add a place, Premier upgrade): a payment still settling
// is never shown as done, a refund is never shown as added, and only an
// https Checkout page is ever opened.
import { EdgeError } from "@/lib/edge";

import { placeCreateReadFailureView, placeCreateReturnView, readStartAnswer, RETURN_POLL_FOR_MS, type PlaceCreatePayment } from "./place-create";
import { refillOutcome, REFILL_POLL_FOR_MS } from "./premier";

const payment = (over: Partial<PlaceCreatePayment> = {}): PlaceCreatePayment => ({
  status: "open",
  amount_cents: 1000,
  name: "Pinto",
  place: null,
  ...over,
});

const edgeError = (status: number) =>
  new EdgeError({ fn: "consumer-place-create-get", kind: "server", retry: "safe", code: `http_${status}`, status, message: "m", body: {}, requestId: null });

describe("placeCreateReturnView", () => {
  it("opens the place once it is created", () => {
    expect(placeCreateReturnView(payment({ status: "created", place: { id: "p1" } }), { elapsedMs: 0, cancelled: false })).toEqual({ kind: "open", placeId: "p1" });
  });
  it("says refunded, never added, for a refund", () => {
    const view = placeCreateReturnView(payment({ status: "refunded" }), { elapsedMs: 0, cancelled: false });
    expect(view).toMatchObject({ kind: "done", tone: "error", title: "search.return.refundedTitle" });
  });
  it("a cancelled open session is not finished", () => {
    expect(placeCreateReturnView(payment(), { elapsedMs: 0, cancelled: true })).toMatchObject({ title: "search.return.notFinishedTitle" });
  });
  it("keeps asking while a paid one is creating, then says it is on its way", () => {
    expect(placeCreateReturnView(payment({ status: "paid" }), { elapsedMs: 0, cancelled: false })).toEqual({ kind: "poll" });
    expect(placeCreateReturnView(payment({ status: "creating" }), { elapsedMs: RETURN_POLL_FOR_MS, cancelled: false })).toMatchObject({ title: "search.return.addingTitle" });
  });
});

describe("placeCreateReadFailureView", () => {
  it("retries a dropped read, fails on a real 4xx", () => {
    expect(placeCreateReadFailureView(edgeError(503), 0)).toBe("retry");
    expect(placeCreateReadFailureView(edgeError(429), 0)).toBe("retry");
    expect(placeCreateReadFailureView(edgeError(404), 0)).toBe("failed");
    expect(placeCreateReadFailureView(edgeError(503), RETURN_POLL_FOR_MS)).toMatchObject({ kind: "done" });
  });
});

describe("readStartAnswer", () => {
  it("opens only an https Checkout with its row", () => {
    expect(readStartAnswer({ url: "https://checkout.stripe.com/c/1", row_id: "r1" })).toEqual({ kind: "checkout", url: "https://checkout.stripe.com/c/1", rowId: "r1" });
    expect(readStartAnswer({ url: "http://checkout.stripe.com/c/1", row_id: "r1" }).kind).toBe("refused");
    expect(readStartAnswer({ url: "https://checkout.stripe.com/c/1" }).kind).toBe("refused");
    expect(readStartAnswer({ exists: true, place: { id: "p1" } })).toEqual({ kind: "exists", placeId: "p1" });
  });
});

describe("refillOutcome", () => {
  const purchase = (status: string) => ({ status, line: "Mesita Pro until Dec 1, 2027", tier: 1, ends_at: null });
  it("says granted only on granted", () => {
    expect(refillOutcome(purchase("granted"), 0)).toEqual({ kind: "granted", line: "Mesita Pro until Dec 1, 2027." });
  });
  it("waits on an open payment, then says it is still confirming", () => {
    expect(refillOutcome(purchase("open"), 0)).toEqual({ kind: "wait" });
    expect(refillOutcome(purchase("open"), REFILL_POLL_FOR_MS)).toEqual({ kind: "confirming" });
  });
  it("says the server's line for anything else, and nothing without a purchase", () => {
    expect(refillOutcome(purchase("refunded"), 0).kind).toBe("said");
    expect(refillOutcome(null, 0)).toEqual({ kind: "none" });
  });
});

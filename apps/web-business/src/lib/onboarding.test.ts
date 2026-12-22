// Onboarding's locks (MESITA-5597, MESITA-7407): the terms come first; Stripe
// and the balance limit request in either order; Mesita approves. The page may
// never draw a step open that the server has not said is reachable: an
// unread step is unknown, not open.
import { describe, expect, it } from "vitest";
import type { CreditLineView } from "./credit-lines";
import { onboardSteps, placeOnboarded, readOnboarding } from "./onboarding";

const line = (o: Partial<CreditLineView>): CreditLineView => ({
  id: "l1", seq: null, state: "pending", kind: "signed", usd_cents: 100_000, currency: "MXN", local_cents: 1_800_000,
  fx_rate: "18.0000", fx_date: "2026-12-01", fx_source: "ecb", fee_min_bps: 0, fee_max_bps: 0, fee_bps: 0,
  terms_version: "v1", signed_at: "2026-12-01T10:00:00Z", signed_by_email: null, decided_at: null, decision_note: null,
  ended_at: null, end_note: null, used_cents: 0, remaining_cents: 0, ...o,
});
const state = (stripe: boolean | null, signed: boolean | null, approved: boolean | null, ever: boolean | null = approved) => ({
  stripe_ready: stripe, credit_account_signed: signed, has_approved_line: approved, ever_approved_line: ever,
});

describe("readOnboarding", () => {
  it("keeps booleans and reads anything else as unknown", () => {
    expect(readOnboarding({ stripe_ready: true, credit_account_signed: false, has_approved_line: "yes", ever_approved_line: true }))
      .toEqual(state(true, false, null, true));
    expect(readOnboarding(undefined)).toEqual(state(null, null, null));
    // Business's place list sends the gate's step alone (MESITA-5865).
    expect(readOnboarding({ ever_approved_line: false })).toEqual(state(null, null, null, false));
  });
});

describe("onboardSteps", () => {
  it("a new place: only the terms are open", () => {
    expect(onboardSteps(state(false, false, false), [])).toMatchObject({ account: "open", stripe: "locked", request: "locked", approval: "locked", limits: "locked", complete: false });
  });
  it("the terms open Stripe and the request together, in either order", () => {
    expect(onboardSteps(state(false, true, false), [])).toMatchObject({ account: "done", stripe: "open", request: "open", approval: "locked" });
    expect(onboardSteps(state(true, true, false), [])).toMatchObject({ stripe: "done", request: "open" });
    expect(onboardSteps(state(false, true, false), [line({})])).toMatchObject({ stripe: "open", request: "done", approval: "review", limits: "review", approved: false });
  });
  it("an unread step is unknown and opens nothing after it", () => {
    expect(onboardSteps(state(false, null, false), [])).toMatchObject({ account: "unknown", stripe: "unknown", request: "unknown" });
    expect(onboardSteps(state(null, true, false), [])).toMatchObject({ stripe: "unknown", request: "open" });
    expect(onboardSteps(state(true, true, null), [])).toMatchObject({ request: "unknown", complete: false });
  });
  it("approved before Stripe is ready: every step but Stripe is done, and the place is not live", () => {
    expect(onboardSteps(state(false, true, false), [line({ state: "approved" })])).toMatchObject({ stripe: "open", request: "done", approval: "done", limits: "review", approved: true, complete: false });
  });
  it("the last request rejected shows Mesita's reason and can be sent again", () => {
    const lines = [
      line({ id: "old", state: "withdrawn", signed_at: "2026-11-20T10:00:00Z" }),
      line({ id: "new", state: "rejected", decision_note: " Too new on Stripe. " }),
    ];
    expect(onboardSteps(state(true, true, false), lines)).toMatchObject({ request: "rejected", rejection: "Too new on Stripe.", approval: "locked", limits: "rejected" });
  });
  it("a request sent after a rejection is under review", () => {
    const lines = [line({ id: "old", state: "rejected", decision_note: "No", signed_at: "2026-11-20T10:00:00Z" }), line({ id: "new" })];
    expect(onboardSteps(state(true, true, false), lines)).toMatchObject({ request: "done", approval: "review", rejection: null });
  });
  it("a live limit finishes onboarding, whatever the requests say", () => {
    expect(onboardSteps(state(true, true, true), [line({})])).toMatchObject({ request: "done", approval: "done", limits: "done", approved: false, complete: true });
  });
});

// The Manage gate (MESITA-5683): Onboard stands in place of Offers and Credit
// until the first line is approved. One-way (MESITA-5865): a place that held
// a line keeps Offers and Credit. A failed read must never take Offers from
// an owner who had it.
describe("placeOnboarded", () => {
  it("Onboard until the first line is approved", () => {
    expect(placeOnboarded(state(false, false, false))).toBe(false);
    expect(placeOnboarded(state(true, false, false))).toBe(false);
    expect(placeOnboarded(state(true, true, false))).toBe(false);
    expect(placeOnboarded(state(true, true, true))).toBe(true);
  });
  it("is one-way: a line approved and later ended, or Stripe that stopped charging, keeps Offers and Credit", () => {
    // The only line was approved, then ended: no live line, but it held one.
    expect(placeOnboarded(state(true, true, false, true))).toBe(true);
    // Stripe stopped charging after the approval.
    expect(placeOnboarded(state(false, true, true, true))).toBe(true);
    expect(placeOnboarded(state(false, false, false, true))).toBe(true);
  });
  it("an unread gate is unknown, never no: the place keeps Offers and Credit", () => {
    expect(placeOnboarded(state(null, null, null, null))).toBe(true);
    expect(placeOnboarded(state(false, false, false, null))).toBe(true);
    expect(placeOnboarded(readOnboarding(undefined))).toBe(true);
  });
});

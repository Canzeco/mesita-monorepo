// MESITA-5383: the mobile reserve flow's plan rules, ported from the deleted web
// guest app's lib/__tests__/reserve-plan.test.ts (MESITA-4393): the form never blocks
// on a lifted cap or an old Edge Function. MESITA-6289: money — the way back
// from Mesita One's Checkout never reads an unpaid return as paid.
import { blocked, capApplies, offerPro, planReturn, returnOutcome, type GuestPlanView } from "./reserve-plan";

const view = (over: Partial<GuestPlanView> = {}): GuestPlanView => ({
  plan: "free",
  granted: false,
  // Free 3, Pro 10 since MESITA-5135.
  cap: 3,
  used: 3,
  price_cents: 100,
  currency: "usd",
  paid_until: null,
  cancel_at_period_end: false,
  cap_lifted: false,
  cap_override: false,
  ...over,
});

describe("fails open", () => {
  it("never blocks when the server did not send the flags", () => {
    const old = view();
    delete old.cap_lifted;
    delete old.cap_override;
    expect(blocked(old)).toBe(false);
    expect(capApplies({ view: old, checking: false, hasLiveTable: false })).toBe(false);
  });
});

describe("blocked and capApplies", () => {
  it("is blocked at zero left unless the cap is lifted", () => {
    expect(blocked(view())).toBe(true);
    expect(blocked(view({ cap_lifted: true }))).toBe(false);
    expect(blocked(view({ used: 1 }))).toBe(false);
  });
  it("applies only after the duplicate check and without a live table", () => {
    expect(capApplies({ view: view(), checking: false, hasLiveTable: false })).toBe(true);
    expect(capApplies({ view: view(), checking: true, hasLiveTable: false })).toBe(false);
    expect(capApplies({ view: view(), checking: false, hasLiveTable: true })).toBe(false);
    expect(capApplies({ view: null, checking: false, hasLiveTable: false })).toBe(false);
  });
});

describe("offerPro", () => {
  it("offers Mesita One only to a blocked Free guest with no operator cap", () => {
    expect(offerPro(view(), true)).toBe(true);
    expect(offerPro(view({ plan: "premium" }), true)).toBe(false);
    expect(offerPro(view({ cap_override: true }), true)).toBe(false);
    expect(offerPro(view({ used: 1 }), true)).toBe(false);
    expect(offerPro(null, true)).toBe(false);
  });
  it("offers nothing while Mesita One is off (MESITA-6959)", () => {
    expect(offerPro(view())).toBe(false);
  });
});

describe("returnOutcome", () => {
  const out = (sessionId: string | null, v: GuestPlanView | null, readFailed = false, hasProMarker = true) =>
    returnOutcome({ hasProMarker, sessionId, view: v, readFailed }).kind;
  it("is none without a marker or a session", () => {
    expect(out(null, view(), false, false)).toBe("none");
  });
  it("is paid only on a paid verdict, or a plan that is already premium", () => {
    expect(out("cs_1", view({ confirmed: "paid", plan: "premium" }))).toBe("paid");
    expect(out("cs_1", view({ confirmed: "failed", plan: "premium" }))).toBe("paid");
    expect(out("cs_1", view({ plan: "premium" }))).toBe("paid");
  });
  it("never reads an unpaid or unread return as paid", () => {
    expect(out("cs_1", view({ confirmed: "pending" }))).toBe("pending");
    expect(out("cs_1", view({ confirmed: "failed" }))).toBe("failed");
    expect(out("cs_1", view())).toBe("check_failed");
    expect(out("cs_1", null, true)).toBe("check_failed");
  });
  it("a cancel offers again while it still helps, else the form", () => {
    // Mesita One is off (MESITA-6959): nothing is offered again, the form shows.
    expect(out(null, view())).toBe("form");
    expect(out(null, view({ used: 1 }))).toBe("form");
  });
});

describe("planReturn", () => {
  it("says paid and drops the session", () => {
    expect(planReturn(view({ confirmed: "paid", plan: "premium" }), "cs_1")).toEqual({ notice: "bookings.reserve.onMesitaOne", error: null, clearSession: true });
  });
  it("keeps a pending session to ask again", () => {
    expect(planReturn(view({ confirmed: "pending" }), "cs_1").clearSession).toBe(false);
  });
  it("a failed payment errs only for a Free guest", () => {
    expect(planReturn(view({ confirmed: "failed" }), "cs_1").error).toBe("bookings.reserve.paymentFailed");
    expect(planReturn(view({ confirmed: "failed", plan: "premium" }), "cs_1").error).toBeNull();
  });
  it("no verdict on a Free guest with a session is a failed check", () => {
    expect(planReturn(view(), "cs_1").error).toBe("me.plan.checkFailed");
    expect(planReturn(view(), null)).toEqual({ notice: null, error: null, clearSession: false });
  });
});

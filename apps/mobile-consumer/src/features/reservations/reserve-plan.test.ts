// MESITA-5383: the mobile reserve flow's plan rules, ported from the web's
// lib/__tests__/reserve-plan.test.ts (MESITA-4393): the form never blocks
// on a lifted cap or an old Edge Function. No Pro offer (MESITA-5870).
import { blocked, capApplies, type GuestPlanView } from "./reserve-plan";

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

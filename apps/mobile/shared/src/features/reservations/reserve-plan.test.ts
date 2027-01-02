// MESITA-4393, MESITA-5383: the form never blocks a guest on a lifted cap or
// on an answer that does not say.
import { blocked, capApplies, type GuestPlanView } from "./reserve-plan";

const view = (over: Partial<GuestPlanView> = {}): GuestPlanView => ({ cap: 3, used: 3, cap_lifted: false, ...over });

describe("fails open", () => {
  it("never blocks when the server did not send the flag", () => {
    const unsaid = view();
    delete unsaid.cap_lifted;
    expect(blocked(unsaid)).toBe(false);
    expect(capApplies({ view: unsaid, checking: false, hasLiveTable: false })).toBe(false);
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

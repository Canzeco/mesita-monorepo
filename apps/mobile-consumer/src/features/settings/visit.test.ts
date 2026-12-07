import { visitPhase } from "./visit";

describe("a bill read by its id: which step it shows", () => {
  it("is a receipt only once the server says completed", () => {
    expect(visitPhase({ statusKey: "completed", signing: false })).toBe("paid");
    expect(visitPhase({ statusKey: "in_progress", signing: false })).toBe("live");
  });

  it("confirms while the waiter's Confirm runs, never paid before the server says so", () => {
    expect(visitPhase({ statusKey: "in_progress", signing: true })).toBe("confirming");
  });

  it("ends unpaid when cancelled, even mid-confirm", () => {
    expect(visitPhase({ statusKey: "cancelled", signing: true })).toBe("ended");
    expect(visitPhase({ statusKey: "cancelled", signing: false })).toBe("ended");
  });
});

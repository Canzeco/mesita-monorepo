// The Connect Stripe dot after Stripe's setup (MESITA-5661). The layout reads
// the stored Stripe snapshot before business-payments-get refreshes it, so on
// the first load after setup it still says "connect Stripe". Offers and
// Onboard ask again after the refresh and mark the place ready: the dot must
// go on that load, and come back only on a newer answer from the layout.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/shell-place-check", () => ({ shellPlaceStatus: async () => "open" }));

import { markOnboarded, markStripeReady, nameShellPlace, needsOnboarding, needsStripeConnect } from "./shell-place";
import { onboardGateHref, placeTabFromPathname } from "./routes";

describe("the Connect Stripe dot", () => {
  it("goes when the read after the Stripe refresh says the account charges, whichever effect ran first", () => {
    // The page's mark lands before the layout's stale answer.
    markStripeReady("p1");
    nameShellPlace({ id: "p1", name: "Uno", photo: null }, true);
    expect(needsStripeConnect("p1")).toBe(false);
    // And after it.
    nameShellPlace({ id: "p2", name: "Dos", photo: null }, true);
    expect(needsStripeConnect("p2")).toBe(true);
    markStripeReady("p2");
    expect(needsStripeConnect("p2")).toBe(false);
    // One place's mark is not another's.
    nameShellPlace({ id: "p1", name: "Uno", photo: null }, true);
    expect(needsStripeConnect("p1")).toBe(true);
  });

  it("comes back when the layout, once caught up, later says the account cannot charge", () => {
    nameShellPlace({ id: "p3", name: "Tres", photo: null }, true);
    markStripeReady("p3");
    nameShellPlace({ id: "p3", name: "Tres", photo: null }, false);
    expect(needsStripeConnect("p3")).toBe(false);
    nameShellPlace({ id: "p3", name: "Tres", photo: null }, true);
    expect(needsStripeConnect("p3")).toBe(true);
  });
});

describe("placeTabFromPathname", () => {
  it("answers no tab for /onboard while genesis_onboard is off", () => {
    expect(placeTabFromPathname("/places/p1/onboard", { onboard: false, bids: false })).toBeNull();
    expect(placeTabFromPathname("/places/p1/onboard", { onboard: true, bids: false })).toBe("onboard");
    expect(placeTabFromPathname("/places/p1/payments", { onboard: false, bids: false })).toBe("payments");
  });
});

// MESITA-5683: the menu lists Onboard in place of Offers and Credit only for
// the place the server said is not onboarded. The layout is not read again on
// a navigation inside the place, so the page's later answer must win.
describe("the Manage rows' onboarding answer", () => {
  it("hides Offers and Credit only on the server's no, and the last answer wins", () => {
    // Nobody has answered for this place: it keeps Offers and Credit.
    expect(needsOnboarding("q1")).toBe(false);
    expect(needsOnboarding(null)).toBe(false);
    nameShellPlace({ id: "q1", name: "Uno", photo: null }, true, false);
    expect(needsOnboarding("q1")).toBe(true);
    // One place's answer is not another's.
    expect(needsOnboarding("q2")).toBe(false);
    // The page read after the layout (the line was approved, or Stripe now
    // charges): the menu flips on that load.
    markOnboarded("q1", true);
    expect(needsOnboarding("q1")).toBe(false);
    // Another place's yes does not clear this one's no.
    markOnboarded("q1", false);
    markOnboarded("q2", true);
    expect(needsOnboarding("q1")).toBe(true);
    // The layout's newer answer is believed.
    nameShellPlace({ id: "q1", name: "Uno", photo: null }, false, true);
    expect(needsOnboarding("q1")).toBe(false);
  });
});

// MESITA-5865: the console layout serves each place's gate with the place
// list, so the menu is right before any layout or page answers (/places,
// /account, the first frame of a hard load). An answer read since wins.
describe("the place list's onboarding answer", () => {
  it("hides Offers and Credit from the first frame, and a later read wins", () => {
    expect(needsOnboarding("s1", false)).toBe(true);
    expect(needsOnboarding("s1", true)).toBe(false);
    // Nothing served (staff on a place they do not run): Offers and Credit.
    expect(needsOnboarding("s1", undefined)).toBe(false);
    expect(needsOnboarding(null, false)).toBe(false);
    // The line was approved since the list was read: the newer answer wins.
    markOnboarded("s1", true);
    expect(needsOnboarding("s1", false)).toBe(false);
    markOnboarded("s2", false);
    expect(needsOnboarding("s2", true)).toBe(true);
  });
});

describe("onboardGateHref", () => {
  it("carries only Stripe's own mark across the redirect", () => {
    expect(onboardGateHref("p1", "onboard")).toBe("/places/p1/onboard");
    expect(onboardGateHref("p1", "onboard", "return")).toBe("/places/p1/onboard?stripe=return");
    expect(onboardGateHref("p1", "payments", "refresh")).toBe("/places/p1/payments?stripe=refresh");
    expect(onboardGateHref("p1", "payments", "x&next=//evil")).toBe("/places/p1/payments");
  });
});

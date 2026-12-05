// The Connect Stripe dot after Stripe's setup (MESITA-5661). The layout reads
// the stored Stripe snapshot before business-payments-get refreshes it, so on
// the first load after setup it still says "connect Stripe". Offers and
// Onboard ask again after the refresh and mark the place ready: the dot must
// go on that load, and come back only on a newer answer from the layout.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/shell-place-check", () => ({ shellPlaceStatus: async () => "open" }));

import { markStripeReady, nameShellPlace, needsStripeConnect } from "./shell-place";
import { placeTabFromPathname } from "./routes";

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
    expect(placeTabFromPathname("/places/p1/onboard", { onboard: false })).toBeNull();
    expect(placeTabFromPathname("/places/p1/onboard", { onboard: true })).toBe("onboard");
    expect(placeTabFromPathname("/places/p1/payments", { onboard: false })).toBe("payments");
  });
});

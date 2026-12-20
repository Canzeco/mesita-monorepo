// MESITA-6026: an unsaved profile draft is lost when the place's layout
// unmounts. These are the two rules that decide when the console asks first.
import { describe, expect, it } from "vitest";
import { guardsPopstate, leavesPlaceTo } from "./historyGuard";

const ORIGIN = "https://business.mesita.ai";
const PLACE = "3f1c2b8e-0000-4000-8000-000000000001";

describe("leavesPlaceTo", () => {
  it("asks before Places, Account or another place", () => {
    expect(leavesPlaceTo("/places", ORIGIN, PLACE)).toBe("/places");
    expect(leavesPlaceTo("/account", ORIGIN, PLACE)).toBe("/account");
    expect(leavesPlaceTo(`${ORIGIN}/places/other-id/visits?customer=ab#x`, ORIGIN, PLACE)).toBe("/places/other-id/visits?customer=ab#x");
  });

  it("lets a tab of the same place through: the draft stays mounted", () => {
    expect(leavesPlaceTo(`/places/${PLACE}/visits`, ORIGIN, PLACE)).toBeNull();
    expect(leavesPlaceTo(`/places/${PLACE}`, ORIGIN, PLACE)).toBeNull();
    expect(leavesPlaceTo(`/places/${PLACE}/profile#reservations`, ORIGIN, PLACE)).toBeNull();
  });

  it("never mistakes a place whose id starts with this one for it", () => {
    expect(leavesPlaceTo(`/places/${PLACE}x/visits`, ORIGIN, PLACE)).toBe(`/places/${PLACE}x/visits`);
  });

  it("leaves another origin to beforeunload", () => {
    expect(leavesPlaceTo("https://dashboard.stripe.com/", ORIGIN, PLACE)).toBeNull();
  });
});

describe("guardsPopstate", () => {
  it("asks on Back only on Profile, never when a Monitor row closes", () => {
    expect(guardsPopstate("profile")).toBe(true);
    expect(guardsPopstate("visits")).toBe(false);
    expect(guardsPopstate("payouts")).toBe(false);
    expect(guardsPopstate(null)).toBe(false);
  });
});

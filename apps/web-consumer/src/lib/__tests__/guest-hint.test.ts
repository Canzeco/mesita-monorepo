// MESITA-5113: the guest-hint warning. The phone's Offers button opens this
// page with `?appGuest=<its signed-in guest>`; a charge warns first when the
// web's own signed-in guest is someone else, never when either side is
// signed out (both null, or one null, is not a mismatch).
import { describe, expect, it } from "vitest";

import { guestHintMismatches } from "../guest-hint";

describe("guestHintMismatches", () => {
  it("is false when the two guests are the same", () => {
    expect(guestHintMismatches("g1", "g1")).toBe(false);
  });

  it("is true when the web guest differs from the phone's hint", () => {
    expect(guestHintMismatches("g1", "g2")).toBe(true);
  });

  it("is false signed out on the web, whatever the phone's hint says", () => {
    expect(guestHintMismatches(null, "g2")).toBe(false);
  });

  it("is false with no hint from the phone", () => {
    expect(guestHintMismatches("g1", null)).toBe(false);
  });

  it("is false with neither side known", () => {
    expect(guestHintMismatches(null, null)).toBe(false);
  });
});

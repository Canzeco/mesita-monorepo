import { describe, expect, it } from "vitest";

import { hereKey } from "@/lib/use-here-name";

// MESITA-2466: the sheet's Current location row names the neighbourhood from
// one name per ~110 m cell, the server's own snap.
describe("Current location names the neighbourhood", () => {
  it("keeps one name per ~110 m cell, the server's own snap", () => {
    expect(hereKey({ lat: 25.651234, lng: -100.289876 })).toBe("25.651,-100.290");
    expect(hereKey({ lat: 25.6514, lng: -100.2902 })).toBe(
      hereKey({ lat: 25.651234, lng: -100.289876 }),
    );
  });
});

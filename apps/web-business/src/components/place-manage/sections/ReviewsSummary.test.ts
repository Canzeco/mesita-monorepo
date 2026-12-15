// MVP test rule (MESITA-2600): only the data guard stays; UI pins were removed (MESITA-2601).
import { describe, expect, it } from "vitest";
import { reviewBoxState } from "./ReviewsSummary";

describe("review boxes", () => {
  it("names the five states from the saved link and the last sync", () => {
    expect(reviewBoxState(false, undefined)).toBe("no-link");
    expect(reviewBoxState(true, undefined)).toBe("never-synced");
    expect(reviewBoxState(true, "synced")).toBe("synced");
    expect(reviewBoxState(true, "error")).toBe("error");
    expect(reviewBoxState(false, "synced")).toBe("no-link");
  });

});

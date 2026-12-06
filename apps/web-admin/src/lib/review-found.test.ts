import { describe, expect, it } from "vitest";
import { reviewFoundFlags } from "./review-found";

describe("reviewFoundFlags", () => {
  it("only treats true as found", () => {
    expect(reviewFoundFlags({ google_found: true, instagram_found: 1 })).toEqual({
      google_found: true,
      instagram_found: false,
      facebook_found: false,
    });
  });
});

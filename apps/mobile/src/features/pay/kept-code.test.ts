import { keptCodeFrom } from "./kept-code";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const kept = (patch: Record<string, unknown> = {}) =>
  JSON.stringify({ owner: "guest-a", url: "https://mesita.ai/t/abc", expiresAt: "2026-12-07T12:05:00Z", ...patch });

describe("the QR kept for no signal (one guest's, until it expires)", () => {
  it("gives the owner their unexpired QR", () => {
    expect(keptCodeFrom(kept(), "guest-a", NOW)).toEqual({ url: "https://mesita.ai/t/abc", expiresAt: "2026-12-07T12:05:00Z" });
  });

  it("never shows one guest's QR to another, or to nobody", () => {
    expect(keptCodeFrom(kept(), "guest-b", NOW)).toBeNull();
    expect(keptCodeFrom(kept(), null, NOW)).toBeNull();
  });

  it("drops an expired, unreadable or malformed one", () => {
    expect(keptCodeFrom(kept({ expiresAt: "2026-12-07T11:59:59Z" }), "guest-a", NOW)).toBeNull();
    expect(keptCodeFrom(kept({ expiresAt: "soon" }), "guest-a", NOW)).toBeNull();
    expect(keptCodeFrom("{not json", "guest-a", NOW)).toBeNull();
    expect(keptCodeFrom(kept({ url: 7 }), "guest-a", NOW)).toBeNull();
    expect(keptCodeFrom(null, "guest-a", NOW)).toBeNull();
  });
});

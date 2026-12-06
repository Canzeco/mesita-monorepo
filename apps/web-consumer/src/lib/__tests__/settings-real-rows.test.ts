import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Legal guard: Settings links to the terms and the privacy policy.
const SETTINGS = readFileSync(
  join(__dirname, "../..", "components", "consumer", "me", "SettingsModal.tsx"),
  "utf8",
);

describe("Settings", () => {
  it("links Terms and Privacy", () => {
    expect(SETTINGS).toContain("MESITA_TERMS_URL");
    expect(SETTINGS).toContain("MESITA_PRIVACY_URL");
  });
});

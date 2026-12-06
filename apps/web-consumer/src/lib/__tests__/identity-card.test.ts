import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// One identity card (Pato, MESITA-2547): the phone is private and lives in
// Settings, never on the card.
const CARD = readFileSync(
  join(__dirname, "../..", "components", "consumer", "IdentityCard.tsx"),
  "utf8",
);

describe("the identity card", () => {
  it("never shows the phone", () => {
    expect(CARD).not.toContain("formatPhoneDisplay");
    expect(CARD).not.toContain("<Phone");
  });
});

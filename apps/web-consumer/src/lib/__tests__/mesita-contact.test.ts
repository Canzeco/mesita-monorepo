import { describe, expect, it } from "vitest";

import { MESITA_PRIVACY_URL, MESITA_TERMS_URL } from "@/lib/mesita-contact";

// The legal rows point at landing.mesita.ai (MESITA-1888), the host web-landing
// serves /terms and /privacy on. A `www.` host there 404'd in production.

describe("public Mesita URLs", () => {
  it("carries no www. host", () => {
    for (const url of [MESITA_TERMS_URL, MESITA_PRIVACY_URL]) {
      expect(url).not.toContain("www.");
      expect(url.startsWith("https://landing.mesita.ai/")).toBe(true);
    }
  });
});

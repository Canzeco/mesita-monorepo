import { describe, expect, it } from "vitest";
import { factOn } from "./mesita-search-facts";
import type { PlaceHit } from "./actions";

// A gap fixture (MESITA-1611): links (3) failed, social (4) and images (6)
// later completed, so the high-water reads 2 while a run may still be done.
const GAP_FIXTURE: PlaceHit = {
  id: "p1",
  slug: "p1",
  name: "Casa Luminar",
  google_name: "Casa Luminar",
  category: null,
  state: "active",
  address: null,
  google_stars_overall: null,
  google_review_count: null,
  google_found: false,
  instagram_found: false,
  facebook_found: false,
  content_state: "ready",
  google_place_id: "ChIJ123",
  seeded: true,
  listed: true,
  request_count: 0,
  enriching: false,
  enriched: false,
  enriched_at: null,
  business_state: "OPERATIONAL",
  enrich_crenup: 2,
  enrich_functions: {
    details: { state: "completed", at: null, detail: null },
    serp: { state: "completed", at: null, detail: null },
    links: { state: "failed", at: null, detail: null },
    social: { state: "completed", at: null, detail: null },
    // reviews (5) never ran — absent from the map entirely.
    images: { state: "completed", at: null, detail: null },
    description: { state: "pending", at: null, detail: null },
    embedding: { state: "pending", at: null, detail: null },
  },
};

describe("factOn enriched — an Enrich run completed (MESITA-2154)", () => {
  it("reads a Created place (ready, no enriched_at) as NOT enriched", () => {
    const created: PlaceHit = {
      ...GAP_FIXTURE,
      content_state: "ready",
      enriched: false,
      enriched_at: null,
      enrich_crenup: 1,
      enrich_functions: null,
    };
    expect(factOn(created, "enriched")).toBe(false);
  });

  it("reads enriched_at set as enriched, whatever the high-water says", () => {
    const enriched: PlaceHit = {
      ...GAP_FIXTURE,
      enriched: true,
      enriched_at: "2026-10-01T00:00:00Z",
    };
    // High-water 2 (a gap at links) — still Enriched: the meter is
    // completeness, not the yes/no.
    expect(factOn(enriched, "enriched")).toBe(true);
    // And a full high-water without a completed run is not Enriched.
    expect(
      factOn({ ...GAP_FIXTURE, enrich_crenup: 8, enriched: false }, "enriched"),
    ).toBe(false);
  });
});

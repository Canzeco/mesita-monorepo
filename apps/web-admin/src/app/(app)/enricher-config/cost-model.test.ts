import { describe, expect, it } from "vitest";

import {
  computeEnrichTickCost,
  computeEnrichmentCost,
} from "./cost-model";
import type { CrenupSettings } from "./crenup-guards";

const base = {
  quality: "efficient" as const,
  gCollect: 5,
  igCollect: 10,
  gAnalyze: 5,
  igAnalyze: 10,
  links: {
    website: 5,
    instagram: 5,
    facebook: 3,
    opentable: 3,
    ubereats: 0,
  },
};

describe("computeEnrichmentCost", () => {
  it("stays finite on the one tier (MESITA-3966)", () => {
    const c = computeEnrichmentCost(base);
    for (const n of [c.perPlace, c.perPlaceSecs]) {
      expect(Number.isFinite(n)).toBe(true);
    }
  });

  it("link N=0 drops the Firecrawl discovery lines", () => {
    const none = computeEnrichmentCost({
      ...base,
      links: {
        website: 0,
        instagram: 0,
        facebook: 0,
        opentable: 0,
        ubereats: 0,
      },
    });
    const firecrawl = none.lines.find((l) => l.label === "Link discovery");
    expect(firecrawl?.active).toBe(false);
    expect(firecrawl?.cost).toBe(0);
    expect(none.active.some((l) => l.label === "Link discovery")).toBe(false);
  });

  it("zero analyze counts drop vision spend", () => {
    const off = computeEnrichmentCost({
      ...base,
      gAnalyze: 0,
      igAnalyze: 0,
    });
    expect(off.lines.find((l) => l.label === "Image descriptions")?.active).toBe(
      false,
    );
    const on = computeEnrichmentCost(base);
    expect(on.perPlace).toBeGreaterThan(off.perPlace);
  });

  it("reviews = 0 drops the Apify Google Maps line", () => {
    const off = computeEnrichmentCost({ ...base, reviews: 0 });
    expect(off.lines.find((l) => l.label === "Google reviews + images")?.active).toBe(false);
    expect(computeEnrichmentCost(base).perPlace).toBeGreaterThan(off.perPlace);
  });
});

const settings: CrenupSettings = {
  gatherGoogleImages: 10,
  gatherInstagramDepth: 10,
  imageVisionEnabled: true,
  saveImagesToStorage: true,
  saveTotalImages: 10,
  analyzeGoogleImages: 10,
  analyzeInstagramImages: 10,
  imageAnalysisPrompt: "",
  imageSortingPrompt: "",
  synthesisQuality: "efficient",
  visionQuality: "efficient",
  perplexityPreset: "pro-search",
  discoverWebsiteN: 5,
  discoverInstagramN: 5,
  discoverFacebookN: 3,
  discoverOpentableN: 3,
  discoverUbereatsN: 0,
  createOnOpenConsumer: true,
  createOnOpenAdmin: true,
  consumerCreatesPerDay: 1000,
  consumerCreatePaid: true,
  consumerCreatePriceCents: 100,
  consumerCreateStartsPerIpHour: 10,
  allowAnyGoogleCategory: false,
  updateEveryViews: 10,
  reviewsUpdateEveryViews: 50,
  updateFirstAfterViews: 10,
  reviewsUpdateFirstAfterViews: 50,
  updateEnabled: true,
  reviewsUpdateEnabled: true,
  enrichEveryViews: 300,
};

describe("instance estimates", () => {
  it("Create and Rebuild bill the whole pipeline for one place (MESITA-6926)", () => {
    const e = computeEnrichTickCost(settings);
    expect(e.active.map((l) => l.label)).toContain("SERP summary");
    expect(e.active.map((l) => l.label)).toContain("Google reviews + images");
  });

  it("prices Maps per review and Facebook at the Free-plan page rate", () => {
    const e = computeEnrichTickCost(settings);
    expect(e.lines.find((l) => l.label === "Google reviews + images")?.cost).toBeCloseTo(0.056, 6);
    expect(e.lines.find((l) => l.label === "Facebook")?.cost).toBe(0.012);
  });

  it("vision off drops image descriptions; reviews are a fixed 100 (MESITA-3939)", () => {
    const e = computeEnrichTickCost({
      ...settings,
      imageVisionEnabled: false,
    });
    expect(e.active.some((l) => l.label === "Image descriptions")).toBe(false);
    expect(e.active.some((l) => l.label === "Google reviews + images")).toBe(true);
  });
});

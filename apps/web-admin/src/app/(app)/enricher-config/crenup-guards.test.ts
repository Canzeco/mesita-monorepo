import { describe, expect, it } from "vitest";

import {
  changedPayload,
  clampFunnel,
  priceCentsFromDollars,
  savePayload,
  type CrenupSettings,
} from "./crenup-guards";

const seed: CrenupSettings = {
  gatherGoogleImages: 10,
  gatherInstagramDepth: 10,
  gatherReviews: 100,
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
  requestThreshold: 5,
  createOnOpenConsumer: true,
  createOnOpenAdmin: true,
  consumerCreatesPerDay: 1000,
  consumerMinGoogleReviews: 10,
  consumerCreatesPerMonth: 10,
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

// Paid Add is money (MESITA-5180): the price and the per-IP cap must land
// inside the bounds the enricher section checks, or a Save 400s.
describe("paid Add bounds", () => {
  it("clamps the price to 50–10000 cents and starts per IP to 1–100", () => {
    const lo = clampFunnel({ ...seed, consumerCreatePriceCents: 10, consumerCreateStartsPerIpHour: 0 });
    expect(lo.consumerCreatePriceCents).toBe(50);
    expect(lo.consumerCreateStartsPerIpHour).toBe(1);
    const hi = clampFunnel({ ...seed, consumerCreatePriceCents: 99999, consumerCreateStartsPerIpHour: 500 });
    expect(hi.consumerCreatePriceCents).toBe(10000);
    expect(hi.consumerCreateStartsPerIpHour).toBe(100);
  });

  it("turns typed dollars into whole cents inside the bounds", () => {
    expect(priceCentsFromDollars(1)).toBe(100);
    expect(priceCentsFromDollars(2.5)).toBe(250);
    expect(priceCentsFromDollars(19.99)).toBe(1999);
    expect(priceCentsFromDollars(0.1)).toBe(50);
    expect(priceCentsFromDollars(500)).toBe(10000);
  });

  it("sends only the switch when only the switch changed", () => {
    expect(changedPayload({ ...seed, consumerCreatePaid: false }, seed)).toEqual({
      consumerCreatePaid: false,
    });
  });
});

describe("clampFunnel", () => {
  it("leaves a legal chain alone", () => {
    expect(clampFunnel(seed)).toEqual(seed);
  });

  it("never lets analyze exceed collect, or gallery exceed analyzed", () => {
    const out = clampFunnel({
      ...seed,
      gatherGoogleImages: 3,
      gatherInstagramDepth: 4,
      analyzeGoogleImages: 9,
      analyzeInstagramImages: 20,
      saveTotalImages: 40,
    });
    expect(out.analyzeGoogleImages).toBe(3);
    expect(out.analyzeInstagramImages).toBe(4);
    expect(out.saveTotalImages).toBe(7);
  });

  it("caps gallery at the DB max even when analyze is larger", () => {
    const next = clampFunnel({
      ...seed,
      analyzeGoogleImages: 10,
      analyzeInstagramImages: 10,
      saveTotalImages: 99,
    });
    expect(next.saveTotalImages).toBe(10);
  });

  it("clamps request threshold to 0–100", () => {
    expect(clampFunnel({ ...seed, requestThreshold: -1 }).requestThreshold).toBe(0);
    expect(clampFunnel({ ...seed, requestThreshold: 999 }).requestThreshold)
      .toBe(100);
  });

  it("Instagram vision Y cannot exceed last-X newest", () => {
    const out = clampFunnel({
      ...seed,
      gatherInstagramDepth: 8,
      analyzeInstagramImages: 30,
    });
    expect(out.analyzeInstagramImages).toBe(8);
  });
});

// A live enrichment_config write (MESITA-3939): the exact keys and values one
// Save sends, written out by hand. Every value is distinct, so a swapped
// mapping fails; the key list is exact, so a model tier can never leak in.
describe("savePayload", () => {
  const s: CrenupSettings = {
    gatherGoogleImages: 7,
    gatherInstagramDepth: 21,
    gatherReviews: 99,
    imageVisionEnabled: false,
    saveImagesToStorage: false,
    saveTotalImages: 6,
    analyzeGoogleImages: 5,
    analyzeInstagramImages: 4,
    imageAnalysisPrompt: "analyse",
    imageSortingPrompt: "sort",
    synthesisQuality: "efficient",
    visionQuality: "efficient",
    perplexityPreset: "deep-research",
    discoverWebsiteN: 1,
    discoverInstagramN: 2,
    discoverFacebookN: 3,
    discoverOpentableN: 8,
    discoverUbereatsN: 9,
    requestThreshold: 11,
    createOnOpenConsumer: false,
    createOnOpenAdmin: true,
    consumerCreatesPerDay: 123,
    consumerMinGoogleReviews: 10,
    consumerCreatesPerMonth: 10,
    consumerCreatePaid: false,
    consumerCreatePriceCents: 250,
    consumerCreateStartsPerIpHour: 17,
    allowAnyGoogleCategory: false,
    updateEveryViews: 12,
    reviewsUpdateEveryViews: 13,
    updateFirstAfterViews: 14,
    reviewsUpdateFirstAfterViews: 15,
    enrichEveryViews: 16,
    updateEnabled: false,
    reviewsUpdateEnabled: true,
  };

  it("sends exactly these 33 keys and values", () => {
    expect(savePayload(s)).toEqual({
      gatherGoogleImages: 7,
      gatherInstagramDepth: 21,
      gatherInstagramPosts: 4,
      gatherReviews: 99,
      imageVisionEnabled: false,
      saveImagesToStorage: false,
      saveTotalImages: 6,
      analyzeGoogleImages: 5,
      analyzeInstagramImages: 4,
      imageAnalysisPrompt: "analyse",
      imageSortingPrompt: "sort",
      discoverWebsiteN: 1,
      discoverInstagramN: 2,
      discoverFacebookN: 3,
      discoverOpentableN: 8,
      discoverUbereatsN: 9,
      requestThreshold: 11,
      createOnOpenConsumer: false,
      createOnOpenAdmin: true,
      consumerCreatesPerDay: 123,
      consumerMinGoogleReviews: 10,
      consumerCreatesPerMonth: 10,
      consumerCreatePaid: false,
      consumerCreatePriceCents: 250,
      consumerCreateStartsPerIpHour: 17,
      allowAnyGoogleCategory: false,
      updateEveryViews: 12,
      reviewsUpdateEveryViews: 13,
      updateFirstAfterViews: 14,
      reviewsUpdateFirstAfterViews: 15,
      enrichEveryViews: 16,
      updateEnabled: false,
      reviewsUpdateEnabled: true,
    });
    expect(Object.keys(savePayload(s)).sort()).toEqual([
      "allowAnyGoogleCategory", "analyzeGoogleImages", "analyzeInstagramImages",
      "consumerCreatePaid", "consumerCreatePriceCents", "consumerCreateStartsPerIpHour",
      "consumerCreatesPerDay", "consumerCreatesPerMonth", "consumerMinGoogleReviews",
      "createOnOpenAdmin", "createOnOpenConsumer", "discoverFacebookN",
      "discoverInstagramN", "discoverOpentableN", "discoverUbereatsN",
      "discoverWebsiteN", "enrichEveryViews", "gatherGoogleImages",
      "gatherInstagramDepth", "gatherInstagramPosts", "gatherReviews",
      "imageAnalysisPrompt", "imageSortingPrompt", "imageVisionEnabled",
      "requestThreshold", "reviewsUpdateEnabled", "reviewsUpdateEveryViews", "reviewsUpdateFirstAfterViews",
      "saveImagesToStorage", "saveTotalImages", "updateEnabled", "updateEveryViews", "updateFirstAfterViews",
    ]);
  });
});

describe("changedPayload", () => {
  it("sends only what changed, so a stale tab never reverts another's save", () => {
    expect(changedPayload({ ...seed, createOnOpenAdmin: false }, seed)).toEqual({ createOnOpenAdmin: false });
    expect(changedPayload(seed, seed)).toEqual({});
  });

  it("sends the image chain together", () => {
    expect(changedPayload({ ...seed, analyzeInstagramImages: 8 }, seed)).toEqual({
      gatherGoogleImages: 10,
      gatherInstagramDepth: 10,
      gatherInstagramPosts: 8,
      analyzeGoogleImages: 10,
      analyzeInstagramImages: 8,
      saveTotalImages: 10,
    });
  });
});

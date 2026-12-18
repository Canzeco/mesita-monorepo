import type { EnrichConfigResponse } from "./actions";
import type { CrenupSettings } from "./crenup-guards";

// What Creation and Updation edit, as the page seeds it from admin-config-get.
// A failed load seeds the fallback and blocks Save, so client defaults cannot
// overwrite the live singleton (MESITA-737).

export const SETTINGS_FALLBACK: CrenupSettings = {
  gatherGoogleImages: 10,
  gatherInstagramDepth: 10,
  imageVisionEnabled: true,
  saveImagesToStorage: true,
  saveTotalImages: 10,
  analyzeGoogleImages: 10,
  analyzeInstagramImages: 10,
  imageAnalysisPrompt: "",
  imageSortingPrompt: "",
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
  consumerCreateStartsPerIpHour: 10,
  allowAnyGoogleCategory: false,
  updateFirstAfterViews: 10,
  updateEveryViews: 10,
  reviewsUpdateFirstAfterViews: 50,
  updateEnabled: true,
  reviewsUpdateEnabled: true,
  reviewsUpdateEveryViews: 50,
  enrichEveryViews: 300,
};

export function crenupSettingsFrom(data: EnrichConfigResponse): CrenupSettings {
  return {
    gatherGoogleImages: data.enrichGatherGoogleImages,
    gatherInstagramDepth: data.enrichGatherInstagramDepth,
    imageVisionEnabled: data.enrichImageVisionEnabled,
    saveImagesToStorage: data.enrichSaveImagesToStorage,
    saveTotalImages: data.enrichSaveTotalImages,
    analyzeGoogleImages: data.enrichAnalyzeGoogleImages,
    analyzeInstagramImages:
      data.enrichAnalyzeInstagramImages,
    imageAnalysisPrompt: data.enrichImageAnalysisPrompt,
    imageSortingPrompt: data.enrichImageSortingPrompt,
    perplexityPreset:
      data.enrichPerplexityPreset ?? "pro-search",
    discoverWebsiteN: data.enrichDiscoverWebsiteN,
    discoverInstagramN: data.enrichDiscoverInstagramN,
    discoverFacebookN: data.enrichDiscoverFacebookN,
    discoverOpentableN: data.enrichDiscoverOpentableN,
    discoverUbereatsN: data.enrichDiscoverUbereatsN,
    createOnOpenConsumer: data.enrichCreateOnOpenConsumer !== false,
    createOnOpenAdmin: data.enrichCreateOnOpenAdmin !== false,
    consumerCreatesPerDay: data.enrichConsumerCreatesPerDay ?? 1000,
    // Code default true (MESITA-5180); the live row is seeded false.
    consumerCreatePaid: data.enrichConsumerCreatePaid !== false,
    consumerCreateStartsPerIpHour:
      data.enrichConsumerCreateStartsPerIpHour ?? 10,
    allowAnyGoogleCategory: data.enrichAllowAnyGoogleCategory === true,
    updateFirstAfterViews: data.updateFirstAfterViews ?? 10,
    updateEveryViews: data.updateEveryViews ?? 10,
    reviewsUpdateFirstAfterViews: data.reviewsUpdateFirstAfterViews ?? 50,
    updateEnabled: data.updateEnabled !== false,
    reviewsUpdateEnabled: data.reviewsUpdateEnabled !== false,
    reviewsUpdateEveryViews: data.reviewsUpdateEveryViews ?? 50,
    enrichEveryViews: data.enrichEveryViews ?? 300,
  };
}

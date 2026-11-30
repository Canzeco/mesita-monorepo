import type { SynthesisQuality } from "@/lib/synthesis-quality";
import type { PerplexityPreset } from "./actions";

// Image-funnel ceilings the EF already CHECKs. The page clamps so a Save
// never 400s on a broken chain (analyze > collect, gallery > analyzed).
export const MAX_GOOGLE_COLLECT = 10;
export const MAX_INSTAGRAM_COLLECT = 30;
export const MAX_SAVE_IMAGES = 10; // DB CHECK app_config_atlas_save_total_images_range

export type CrenupSettings = {
  gatherGoogleImages: number;
  gatherInstagramDepth: number;
  gatherReviews: number;
  imageVisionEnabled: boolean;
  saveImagesToStorage: boolean;
  saveTotalImages: number;
  analyzeGoogleImages: number;
  analyzeInstagramImages: number;
  imageAnalysisPrompt: string;
  imageSortingPrompt: string;
  synthesisQuality: SynthesisQuality;
  visionQuality: SynthesisQuality;
  perplexityPreset: PerplexityPreset;
  discoverWebsiteN: number;
  discoverInstagramN: number;
  discoverFacebookN: number;
  discoverOpentableN: number;
  discoverUbereatsN: number;
  requestThreshold: number;
  /** Create the profile on open — one switch per app (MESITA-2298). */
  createOnOpenConsumer: boolean;
  createOnOpenAdmin: boolean;
  /** Places one guest may create per rolling 24 h (MESITA-2376). */
  consumerCreatesPerDay: number;
  /** The Create gates (MESITA-4681): guests need this many Google reviews… */
  consumerMinGoogleReviews: number;
  /** …and add at most this many places a calendar month. */
  consumerCreatesPerMonth: number;
  /** Paid Add (MESITA-5180): guests pay to add a NEW place; opening one
   *  already on Mesita stays free. Code default true; live seeds false. */
  consumerCreatePaid: boolean;
  /** What one Add costs, US cents (50–10000; currency fixed usd). */
  consumerCreatePriceCents: number;
  /** Checkout starts one IP may open per hour (1–100). */
  consumerCreateStartsPerIpHour: number;
  /** Every app: Create may add a place outside Atlas's Google categories. */
  allowAnyGoogleCategory: boolean;
  /** Fast Update: first after N, then every M views (MESITA-3934). */
  updateFirstAfterViews: number;
  updateEveryViews: number;
  /** Deep Update: first after N, then every M views. */
  reviewsUpdateFirstAfterViews: number;
  /** Fast Update / Deep Update on/off (MESITA-5288). */
  updateEnabled: boolean;
  reviewsUpdateEnabled: boolean;
  reviewsUpdateEveryViews: number;
  /** Deep Enrich then every M views (its first-after is requestThreshold). */
  enrichEveryViews: number;
};

const clampN = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, Math.round(v)));

// Paid Add bounds (MESITA-5180) — the same ranges the enricher section checks.
export const CREATE_PRICE_CENTS_MIN = 50;
export const CREATE_PRICE_CENTS_MAX = 10000;
export const CREATE_STARTS_PER_IP_HOUR_MIN = 1;
export const CREATE_STARTS_PER_IP_HOUR_MAX = 100;

/** Dollars typed on the page → whole cents inside the stored bounds. */
export function priceCentsFromDollars(dollars: number): number {
  return clampN(dollars * 100, CREATE_PRICE_CENTS_MIN, CREATE_PRICE_CENTS_MAX);
}

export function clampFunnel(s: CrenupSettings): CrenupSettings {
  const gatherGoogleImages = clampN(s.gatherGoogleImages, 1, MAX_GOOGLE_COLLECT);
  const gatherInstagramDepth = clampN(
    s.gatherInstagramDepth,
    1,
    MAX_INSTAGRAM_COLLECT,
  );
  const analyzeGoogleImages = clampN(
    s.analyzeGoogleImages,
    1,
    gatherGoogleImages,
  );
  const analyzeInstagramImages = clampN(
    s.analyzeInstagramImages,
    1,
    gatherInstagramDepth,
  );
  return {
    ...s,
    gatherGoogleImages,
    gatherInstagramDepth,
    analyzeGoogleImages,
    analyzeInstagramImages,
    saveTotalImages: clampN(
      s.saveTotalImages,
      1,
      Math.min(MAX_SAVE_IMAGES, analyzeGoogleImages + analyzeInstagramImages),
    ),
    requestThreshold: clampN(s.requestThreshold, 0, 100),
    consumerCreatePriceCents: clampN(
      s.consumerCreatePriceCents,
      CREATE_PRICE_CENTS_MIN,
      CREATE_PRICE_CENTS_MAX,
    ),
    consumerCreateStartsPerIpHour: clampN(
      s.consumerCreateStartsPerIpHour,
      CREATE_STARTS_PER_IP_HOUR_MIN,
      CREATE_STARTS_PER_IP_HOUR_MAX,
    ),
  };
}

/**
 * What one Save sends (MESITA-3939). Pure, so its exact keys are pinned by a
 * test: a live enrichment_config write. Model tiers (synthesisQuality,
 * visionQuality, perplexityPreset) are Models' and never sent from here.
 * `gatherInstagramPosts` mirrors the analyzed-Instagram count, as before.
 */
export function savePayload(s: CrenupSettings) {
  return {
    gatherGoogleImages: s.gatherGoogleImages,
    gatherInstagramDepth: s.gatherInstagramDepth,
    gatherInstagramPosts: s.analyzeInstagramImages,
    gatherReviews: s.gatherReviews,
    imageVisionEnabled: s.imageVisionEnabled,
    saveImagesToStorage: s.saveImagesToStorage,
    saveTotalImages: s.saveTotalImages,
    analyzeGoogleImages: s.analyzeGoogleImages,
    analyzeInstagramImages: s.analyzeInstagramImages,
    imageAnalysisPrompt: s.imageAnalysisPrompt,
    imageSortingPrompt: s.imageSortingPrompt,
    discoverWebsiteN: s.discoverWebsiteN,
    discoverInstagramN: s.discoverInstagramN,
    discoverFacebookN: s.discoverFacebookN,
    discoverOpentableN: s.discoverOpentableN,
    discoverUbereatsN: s.discoverUbereatsN,
    requestThreshold: s.requestThreshold,
    createOnOpenConsumer: s.createOnOpenConsumer,
    createOnOpenAdmin: s.createOnOpenAdmin,
    consumerCreatesPerDay: s.consumerCreatesPerDay,
    consumerMinGoogleReviews: s.consumerMinGoogleReviews,
    consumerCreatesPerMonth: s.consumerCreatesPerMonth,
    consumerCreatePaid: s.consumerCreatePaid,
    consumerCreatePriceCents: s.consumerCreatePriceCents,
    consumerCreateStartsPerIpHour: s.consumerCreateStartsPerIpHour,
    allowAnyGoogleCategory: s.allowAnyGoogleCategory,
    updateEveryViews: s.updateEveryViews,
    reviewsUpdateEveryViews: s.reviewsUpdateEveryViews,
    updateFirstAfterViews: s.updateFirstAfterViews,
    reviewsUpdateFirstAfterViews: s.reviewsUpdateFirstAfterViews,
    updateEnabled: s.updateEnabled,
    reviewsUpdateEnabled: s.reviewsUpdateEnabled,
    enrichEveryViews: s.enrichEveryViews,
  };
}

/** The EF checks these as one chain, so they travel together. */
const FUNNEL_KEYS = [
  "gatherGoogleImages",
  "gatherInstagramDepth",
  "gatherInstagramPosts",
  "analyzeGoogleImages",
  "analyzeInstagramImages",
  "saveTotalImages",
] as const;

/** Only what this page changed: an open tab never writes back knobs another
 *  tab saved since. */
export function changedPayload(
  next: CrenupSettings,
  saved: CrenupSettings,
): Partial<ReturnType<typeof savePayload>> {
  const a = savePayload(next);
  const b = savePayload(saved);
  const funnel = FUNNEL_KEYS.some((k) => a[k] !== b[k]);
  return Object.fromEntries(
    Object.entries(a).filter(
      ([k, v]) =>
        v !== b[k as keyof typeof b] ||
        (funnel && (FUNNEL_KEYS as readonly string[]).includes(k)),
    ),
  );
}

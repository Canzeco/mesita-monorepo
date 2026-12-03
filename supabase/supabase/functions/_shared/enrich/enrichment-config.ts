// DEFAULT_IMAGE_*_PROMPT: twin of render/src/images.ts, pinned by render-twins.test.ts.
// Crenup (enricher) knobs: app_config.enrichment_config (MESITA-1248).
//
// Folds the 20 leftover atlas_* scalar columns into one jsonb, matching the
// whole-blob-per-domain pattern (discovery_config, reservations_config, …).
// Wire camelCase is unchanged — admin-web-get-config and the `enricher`
// section of admin-web-update-config still speak enrichGatherGoogleImages etc.
// enrichment_triggers stays its own jsonb; the Crenup page already saves that
// whole grid.
//
// Ranges re-encode the CHECKs that used to sit on the scalar columns. The
// image-funnel lock (analyze ≤ keep per source · save ≤ analyzed total) stays
// write-path only, same as before.
//
// atlasPerRunCostCapUsd is gone (MESITA-2144): no run ever read it once the
// dollar abort was retired. A stored copy is unknown here, so it is dropped on
// the next write, the same as any other leftover key.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { ENRICH_FIELD_LIMITS } from "./enrich-field-limits.ts";
import { asRecord } from "../core/config-coerce.ts";

export const DEFAULT_IMAGE_ANALYSIS_PROMPT =
  "Describe this place photo: subject (ambience / interior / exterior / food / people / detail), visual quality, lighting, and whether it is representative and appealing. Be concise and factual.";
export const DEFAULT_IMAGE_SORTING_PROMPT =
  "Rank these place photos best to worst for a should-we-go-tonight decision. We sell EXPERIENCES: weight beautiful place / ambience / vibe shots EQUALLY with food. Favor visual quality, representativeness, and a balanced mix. Drop duplicates, blurry, dark, or text-heavy images. As a minor tie-breaker only (never a primary or secondary criterion), prefer a hero whose shape is close to square over a strongly horizontal or vertical one, because the app shows it in a square tile.";

// Two tiers since MESITA-2126. A legacy "high" (same gpt-4o as "standard") is
// mapped explicitly: the generic fallback below is the cheap default, so an
// unmapped "high" would silently downgrade the place to gpt-4o-mini.
const QUALITY = new Set(["efficient"]);
const PERPLEXITY = new Set([
  "fast-search",
  "pro-search",
  "deep-research",
  "advanced-deep-research",
]);

export type EnrichmentConfig = {
  enrichGatherGoogleImages: number;
  enrichGatherInstagramDepth: number;
  enrichGatherInstagramPosts: number;
  enrichGatherReviews: number;
  enrichImageVisionEnabled: boolean;
  enrichAnalyzeGoogleImages: number;
  enrichAnalyzeInstagramImages: number;
  enrichSaveTotalImages: number;
  enrichSaveImagesToStorage: boolean;
  enrichImageAnalysisPrompt: string;
  enrichImageSortingPrompt: string;
  enrichSynthesisQuality: string;
  enrichVisionQuality: string;
  enrichPerplexityPreset: string;
  enrichDiscoverWebsiteN: number;
  enrichDiscoverInstagramN: number;
  enrichDiscoverFacebookN: number;
  enrichDiscoverOpentableN: number;
  enrichDiscoverUbereatsN: number;
  /** Deep Enrich's FIRST AFTER N views: the first run starts when
   *  request_count reaches this. */
  enrichRequestThreshold: number;
  /**
   * Deep Enrich THEN EVERY M VIEWS (MESITA-3934): after the first run, again
   * each time the count is the first-after plus a multiple of M. Only on a
   * place with no owner (enrich-start.ts). 0 = never again.
   */
  enrichEveryViews: number;
  /** Fast Update on/off (MESITA-5288). Off, neither views nor a create run it. */
  updateEnabled: boolean;
  /** Fast Update's FIRST AFTER N views (MESITA-3934). 0 = right after create (MESITA-5285). */
  updateFirstAfterViews: number;
  /**
   * UPDATE EVERY N VIEWS (MESITA-2997): the same view count runs Google
   * Update each time it lands on a multiple of N (10, 20, 30…), enriched or
   * not. 0 turns it off.
   */
  updateEveryViews: number;
  /**
   * UPDATE REVIEWS EVERY N VIEWS (MESITA-3159): the same count runs Update
   * Reviews (Google stars, the Apify review list, Instagram and Facebook
   * followers) on each multiple of N. Far rarer than Google Update: each run
   * is a paid Apify scrape. 0 turns it off.
   */
  reviewsUpdateEveryViews: number;
  /** Deep Update on/off (MESITA-5288). Off, neither views nor a create run it. */
  reviewsUpdateEnabled: boolean;
  /** Deep Update's FIRST AFTER N views (MESITA-3934). 0 = right after create (MESITA-5285). */
  reviewsUpdateFirstAfterViews: number;
  /**
   * CREATE ON OPEN (MESITA-2298): opening a Google-only result's full
   * profile is the one thing that mints a Mesita Place — one switch per app.
   * Off, the consumer app's open answers 403 `create_on_open_off` and the
   * admin app's Find row keeps its Google Maps link; an explicit admin
   * Create is never gated.
   */
  enrichCreateOnOpenConsumer: boolean;
  enrichCreateOnOpenAdmin: boolean;
  /**
   * Places one guest may create per rolling 24 h (MESITA-2376; was a
   * hardcoded 20 in create-quota.ts). 1000 while in test mode — lower it
   * before launch.
   */
  enrichConsumerCreatesPerDay: number;
  /**
   * CREATE GATES (MESITA-4681, Pato 2026-11-22). A guest may add a place only
   * with at least this many Google reviews (consumer app only; the preview
   * still shows the place) …
   */
  enrichConsumerMinGoogleReviews: number;
  /** … and at most this many places per calendar month (Mexico City). */
  enrichConsumerCreatesPerMonth: number;
  /**
   * Universal, every app: on, Create skips both place-type gates (Discovery's
   * Mesita place types and Atlas's allowed Google categories); the rating and
   * review floors still apply. Off by default.
   */
  enrichAllowAnyGoogleCategory: boolean;
  /**
   * ADDING A PLACE COSTS MONEY (MESITA-5180, Pato 2026-11-29: "it costs one
   * dollar to create or add new place"). On, a guest adds a NEW place only by
   * paying `enrichConsumerCreatePriceCents` (USD) through Stripe Checkout
   * (consumer-web-start-place-create); consumer-web-create-place answers 402
   * `payment_required` for a new google_place_id, and the 24 h quota and the
   * monthly cap do not apply to paid adds. Off, the free create is back with
   * both caps. Code default on; the migration seeded the live row off.
   */
  enrichConsumerCreatePaid: boolean;
  /** The price of one add, in US cents (50–10000, default 1000 = US$10 since MESITA-5326). */
  enrichConsumerCreatePriceCents: number;
  /** Paid-add starts per hour from one IP address, across accounts (1–100, default 10). */
  enrichConsumerCreateStartsPerIpHour: number;
  /**
   * FIELD LIMITS (MESITA-4581, Pato 2026-11-21: "two limits. One for on
   * create, other for on enrich … LIMITS FOR BOTH FOR EACH FIELD"). How many
   * Mesita Families, Presentation characters and Mesita tags the Description
   * step keeps on Create's door and on Enrich (the families re-pick runs as
   * Enrich). Each binds twice: the prompt asks for at most N and the save
   * keeps at most N. The hard ceiling stays ENRICH_FIELD_LIMITS (7 · 2000 ·
   * 20), which the editor and the database enforce. Google Update writes none
   * of the three, so it has no limit. Set on Atlas.
   */
  createFamiliesMax: number;
  enrichFamiliesMax: number;
  createPresentationMaxChars: number;
  enrichPresentationMaxChars: number;
  createTagsMax: number;
  enrichTagsMax: number;
};

/** The lowest Presentation limit Atlas accepts: below it a paragraph does not fit. */
export const PRESENTATION_LIMIT_MIN = 200;

/** The six field limits as one stage's numbers. */
export type StageFieldLimits = { families: number; presentation: number; tags: number };

/** One field's limits as Atlas shows them: Create's, Enrich's, the hard ceiling. */
export type FieldLimitRow = { create: number; enrich: number; min: number; max: number };

/** The three fields' limits for Atlas (MESITA-4581). */
export function fieldLimitsView(cfg: EnrichmentConfig): {
  families: FieldLimitRow;
  presentation: FieldLimitRow;
  tags: FieldLimitRow;
} {
  return {
    families: { create: cfg.createFamiliesMax, enrich: cfg.enrichFamiliesMax, min: 1, max: ENRICH_FIELD_LIMITS.familiesPerPlace.max },
    presentation: {
      create: cfg.createPresentationMaxChars,
      enrich: cfg.enrichPresentationMaxChars,
      min: PRESENTATION_LIMIT_MIN,
      max: ENRICH_FIELD_LIMITS.description.max,
    },
    tags: { create: cfg.createTagsMax, enrich: cfg.enrichTagsMax, min: 0, max: ENRICH_FIELD_LIMITS.tagsPerPlace.max },
  };
}

export function stageFieldLimits(
  cfg: Pick<
    EnrichmentConfig,
    | "createFamiliesMax" | "enrichFamiliesMax"
    | "createPresentationMaxChars" | "enrichPresentationMaxChars"
    | "createTagsMax" | "enrichTagsMax"
  >,
  stage: "create" | "enrich",
): StageFieldLimits {
  return stage === "create"
    ? { families: cfg.createFamiliesMax, presentation: cfg.createPresentationMaxChars, tags: cfg.createTagsMax }
    : { families: cfg.enrichFamiliesMax, presentation: cfg.enrichPresentationMaxChars, tags: cfg.enrichTagsMax };
}

export const CONSUMER_CREATES_PER_DAY_MAX = 10000;
export const CONSUMER_CREATES_PER_MONTH_MAX = 10000;
export const CONSUMER_MIN_GOOGLE_REVIEWS_MAX = 100000;
export const UPDATE_EVERY_VIEWS_MAX = 1000;
export const CONSUMER_CREATE_PRICE_CENTS_MIN = 50;
export const CONSUMER_CREATE_PRICE_CENTS_MAX = 10000;
export const CONSUMER_CREATE_STARTS_PER_IP_HOUR_MAX = 100;

export const DEFAULT_ENRICHMENT_CONFIG: EnrichmentConfig = {
  enrichGatherGoogleImages: 10,
  enrichGatherInstagramDepth: 10,
  enrichGatherInstagramPosts: 10,
  enrichGatherReviews: ENRICH_FIELD_LIMITS.googleReviews.max,
  enrichImageVisionEnabled: true,
  enrichAnalyzeGoogleImages: 10,
  enrichAnalyzeInstagramImages: 10,
  enrichSaveTotalImages: ENRICH_FIELD_LIMITS.photos.max,
  enrichSaveImagesToStorage: true,
  enrichImageAnalysisPrompt: DEFAULT_IMAGE_ANALYSIS_PROMPT,
  enrichImageSortingPrompt: DEFAULT_IMAGE_SORTING_PROMPT,
  enrichSynthesisQuality: "efficient",
  enrichVisionQuality: "efficient",
  enrichPerplexityPreset: "pro-search",
  enrichDiscoverWebsiteN: 5,
  enrichDiscoverInstagramN: 5,
  enrichDiscoverFacebookN: 5,
  enrichDiscoverOpentableN: 3,
  enrichDiscoverUbereatsN: 2,
  enrichRequestThreshold: 10, // MESITA-2653: Pato, "set it to 10"
  enrichEveryViews: 300, // MESITA-3934: Deep Enrich again, a paid Render run
  updateFirstAfterViews: 10,
  updateEveryViews: 10, // MESITA-2997: Pato, "every 10 visits"
  reviewsUpdateFirstAfterViews: 50,
  reviewsUpdateEveryViews: 50, // MESITA-3159: rarer than Google Update (Apify cost)
  enrichCreateOnOpenConsumer: true,
  enrichCreateOnOpenAdmin: true,
  updateEnabled: true,
  reviewsUpdateEnabled: true,
  enrichConsumerCreatesPerDay: 1000,
  enrichConsumerMinGoogleReviews: 10,
  enrichConsumerCreatesPerMonth: 10,
  enrichAllowAnyGoogleCategory: false,
  enrichConsumerCreatePaid: true,
  enrichConsumerCreatePriceCents: 1000, // US$10 since MESITA-5326
  enrichConsumerCreateStartsPerIpHour: 10,
  // MESITA-4581: Pato's example ("ON CREATE … 3, BUT ON ENRICH WE SAVE 5")
  // for families; Create's thin door writes a shorter text and fewer tags.
  createFamiliesMax: 3,
  enrichFamiliesMax: 5,
  createPresentationMaxChars: 1000,
  enrichPresentationMaxChars: ENRICH_FIELD_LIMITS.description.max,
  createTagsMax: 10,
  enrichTagsMax: ENRICH_FIELD_LIMITS.tagsPerPlace.max,
};

function intIn(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : fallback;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

// MESITA-3966: one tier. A legacy economy / standard / high is not an error, it
// reads as the fallback (efficient).
function quality(v: unknown, fallback: string): string {
  return typeof v === "string" && QUALITY.has(v) ? v : fallback;
}

function preset(v: unknown, fallback: string): string {
  return typeof v === "string" && PERPLEXITY.has(v) ? v : fallback;
}

function prompt(v: unknown, fallback: string): string {
  if (typeof v !== "string") return fallback;
  const t = v.trim();
  if (t.length === 0) return fallback;
  return t.length > 4000 ? t.slice(0, 4000) : t;
}

export function normalizeEnrichmentConfig(raw: unknown): EnrichmentConfig {
  const r = asRecord(raw);
  const d = DEFAULT_ENRICHMENT_CONFIG;
  return {
    enrichGatherGoogleImages: intIn(r.enrichGatherGoogleImages, 0, 10, d.enrichGatherGoogleImages),
    enrichGatherInstagramDepth: intIn(r.enrichGatherInstagramDepth, 1, 30, d.enrichGatherInstagramDepth),
    enrichGatherInstagramPosts: intIn(r.enrichGatherInstagramPosts, 0, 30, d.enrichGatherInstagramPosts),
    enrichGatherReviews: intIn(r.enrichGatherReviews, 0, 100, d.enrichGatherReviews),
    enrichImageVisionEnabled: r.enrichImageVisionEnabled !== false,
    enrichAnalyzeGoogleImages: intIn(r.enrichAnalyzeGoogleImages, 0, 10, d.enrichAnalyzeGoogleImages),
    enrichAnalyzeInstagramImages: intIn(
      r.enrichAnalyzeInstagramImages,
      0,
      30,
      d.enrichAnalyzeInstagramImages,
    ),
    enrichSaveTotalImages: intIn(r.enrichSaveTotalImages, 0, 10, d.enrichSaveTotalImages),
    enrichSaveImagesToStorage: r.enrichSaveImagesToStorage !== false,
    enrichImageAnalysisPrompt: prompt(r.enrichImageAnalysisPrompt, d.enrichImageAnalysisPrompt),
    enrichImageSortingPrompt: prompt(r.enrichImageSortingPrompt, d.enrichImageSortingPrompt),
    enrichSynthesisQuality: quality(r.enrichSynthesisQuality, d.enrichSynthesisQuality),
    enrichVisionQuality: quality(r.enrichVisionQuality, d.enrichVisionQuality),
    enrichPerplexityPreset: preset(r.enrichPerplexityPreset, d.enrichPerplexityPreset),
    enrichDiscoverWebsiteN: intIn(r.enrichDiscoverWebsiteN, 0, 10, d.enrichDiscoverWebsiteN),
    enrichDiscoverInstagramN: intIn(r.enrichDiscoverInstagramN, 0, 10, d.enrichDiscoverInstagramN),
    enrichDiscoverFacebookN: intIn(r.enrichDiscoverFacebookN, 0, 10, d.enrichDiscoverFacebookN),
    enrichDiscoverOpentableN: intIn(r.enrichDiscoverOpentableN, 0, 10, d.enrichDiscoverOpentableN),
    enrichDiscoverUbereatsN: intIn(r.enrichDiscoverUbereatsN, 0, 10, d.enrichDiscoverUbereatsN),
    enrichRequestThreshold: intIn(r.enrichRequestThreshold, 0, 100, d.enrichRequestThreshold),
    enrichEveryViews: intIn(r.enrichEveryViews, 0, UPDATE_EVERY_VIEWS_MAX, d.enrichEveryViews),
    updateEveryViews: intIn(r.updateEveryViews, 0, UPDATE_EVERY_VIEWS_MAX, d.updateEveryViews),
    reviewsUpdateEveryViews: intIn(r.reviewsUpdateEveryViews, 0, UPDATE_EVERY_VIEWS_MAX, d.reviewsUpdateEveryViews),
    // A blob saved before MESITA-3934 has no first-after: it starts at its own
    // every-N, so the live schedule (N, 2N, 3N…) does not move on deploy.
    updateFirstAfterViews: intIn(
      r.updateFirstAfterViews,
      0,
      UPDATE_EVERY_VIEWS_MAX,
      intIn(r.updateEveryViews, 0, UPDATE_EVERY_VIEWS_MAX, d.updateEveryViews),
    ),
    reviewsUpdateFirstAfterViews: intIn(
      r.reviewsUpdateFirstAfterViews,
      0,
      UPDATE_EVERY_VIEWS_MAX,
      intIn(r.reviewsUpdateEveryViews, 0, UPDATE_EVERY_VIEWS_MAX, d.reviewsUpdateEveryViews),
    ),
    enrichCreateOnOpenConsumer: r.enrichCreateOnOpenConsumer !== false,
    enrichCreateOnOpenAdmin: r.enrichCreateOnOpenAdmin !== false,
    // A blob saved before MESITA-5288 has no switch: on, as it ran.
    updateEnabled: r.updateEnabled !== false,
    reviewsUpdateEnabled: r.reviewsUpdateEnabled !== false,
    enrichConsumerCreatesPerDay: intIn(
      r.enrichConsumerCreatesPerDay,
      1,
      CONSUMER_CREATES_PER_DAY_MAX,
      d.enrichConsumerCreatesPerDay,
    ),
    enrichConsumerMinGoogleReviews: intIn(
      r.enrichConsumerMinGoogleReviews,
      0,
      CONSUMER_MIN_GOOGLE_REVIEWS_MAX,
      d.enrichConsumerMinGoogleReviews,
    ),
    enrichConsumerCreatesPerMonth: intIn(
      r.enrichConsumerCreatesPerMonth,
      1,
      CONSUMER_CREATES_PER_MONTH_MAX,
      d.enrichConsumerCreatesPerMonth,
    ),
    enrichAllowAnyGoogleCategory: r.enrichAllowAnyGoogleCategory === true,
    enrichConsumerCreatePaid: r.enrichConsumerCreatePaid !== false,
    enrichConsumerCreatePriceCents: intIn(
      r.enrichConsumerCreatePriceCents,
      CONSUMER_CREATE_PRICE_CENTS_MIN,
      CONSUMER_CREATE_PRICE_CENTS_MAX,
      d.enrichConsumerCreatePriceCents,
    ),
    enrichConsumerCreateStartsPerIpHour: intIn(
      r.enrichConsumerCreateStartsPerIpHour,
      1,
      CONSUMER_CREATE_STARTS_PER_IP_HOUR_MAX,
      d.enrichConsumerCreateStartsPerIpHour,
    ),
    createFamiliesMax: intIn(r.createFamiliesMax, 1, ENRICH_FIELD_LIMITS.familiesPerPlace.max, d.createFamiliesMax),
    enrichFamiliesMax: intIn(r.enrichFamiliesMax, 1, ENRICH_FIELD_LIMITS.familiesPerPlace.max, d.enrichFamiliesMax),
    createPresentationMaxChars: intIn(
      r.createPresentationMaxChars,
      PRESENTATION_LIMIT_MIN,
      ENRICH_FIELD_LIMITS.description.max,
      d.createPresentationMaxChars,
    ),
    enrichPresentationMaxChars: intIn(
      r.enrichPresentationMaxChars,
      PRESENTATION_LIMIT_MIN,
      ENRICH_FIELD_LIMITS.description.max,
      d.enrichPresentationMaxChars,
    ),
    createTagsMax: intIn(r.createTagsMax, 0, ENRICH_FIELD_LIMITS.tagsPerPlace.max, d.createTagsMax),
    enrichTagsMax: intIn(r.enrichTagsMax, 0, ENRICH_FIELD_LIMITS.tagsPerPlace.max, d.enrichTagsMax),
  };
}

// Read + normalize app_config.enrichment_config (row id=1). A read error or a
// missing row yields the defaults. The select is a single string LITERAL on
// purpose: supabase-js infers the row type only from a literal argument.
export async function loadEnrichmentConfig(
  admin: SupabaseClient,
): Promise<EnrichmentConfig> {
  const { data } = await admin
    .from("app_config")
    .select("enrichment_config")
    .eq("id", 1)
    .maybeSingle();
  return normalizeEnrichmentConfig(
    (data as { enrichment_config?: unknown } | null)?.enrichment_config,
  );
}

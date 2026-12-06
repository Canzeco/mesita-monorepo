// _shared/admin/config-section-enricher.ts — the `enricher` section's write.
//
// Was admin-web-update-enricher-config (MESITA-1724 collapse). Partial-update
// of the Enricher research knobs on app_config.enrichment_config (MESITA-1248
// fold of the leftover atlas_* scalars), written from the admin console's
// Crenup → Configuration page. Each field is optional; only the keys present in
// the body are merged, so the UI can save one control at a time — which is why
// this section owns its write instead of riding the generic whole-blob path.
// The knobs arrive FLAT on the body, not under `config`.
//
//   gatherGoogleImages (1–10)
//   gatherInstagramDepth (1–30, download) / gatherInstagramPosts (1–30, keep ≤ depth)
//   gatherReviews (0–100)
//   analyzeGoogleImages (1–10, ≤ gatherGoogleImages) /
//     analyzeInstagramImages (1–30, ≤ gatherInstagramPosts)
//   saveTotalImages (1–10, ≤ analyzeGoogle + analyzeInstagram)
//   saveImagesToStorage (boolean)
//   discover{Website,Instagram,Facebook,Opentable,Ubereats}N (0–10)
//   imageAnalysisPrompt / imageSortingPrompt
//   createOnOpenConsumer / createOnOpenAdmin (boolean, MESITA-2298)
//   consumerCreatesPerDay (1–10000, MESITA-2376): the Add sheet's previews per day
//   consumerMinGoogleReviews (0–100000), consumerCreatesPerMonth (1–10000),
//     allowAnyGoogleCategory (boolean, every app): the Create gates (MESITA-4681)
//   consumerCreatePaid (boolean), consumerCreatePriceCents (50–10000),
//     consumerCreateStartsPerIpHour (1–100): paid adds (MESITA-5180)
//   createFamiliesMax / enrichFamiliesMax (1–7), createPresentationMaxChars /
//     enrichPresentationMaxChars (200–2000), createTagsMax / enrichTagsMax
//     (0–20): Atlas's field limits (MESITA-4581)
//
// READ-MERGE-WRITE of the jsonb, conditional on the `expectedUpdatedAt` the
// page loaded (flat on the body like the knobs): none or a stale one is 409
// and nothing is written, so a stale page never lays its knobs over a newer
// save (MESITA-5979). enrichment_triggers stays its own column, and this is
// the one section whose write touches two.
//
// There is deliberately no `enricher` READ override: admin-config-get's
// no-section payload is what the Crenup page loads, and it returns
// enrichment_config, enrichment_triggers and their meta together.
import { jsonError, jsonOk } from "../core/http.ts";
import { readAppConfig, requireExpectedUpdatedAt, writeAppConfig } from "./write-config.ts";
import type { ConfigSection, SectionWriteContext } from "./config-section-base.ts";
import { normalizeEnrichmentTriggers } from "../enrich/enrich-triggers.ts";
import { ENRICH_FIELD_LIMITS } from "../enrich/enrich-field-limits.ts";
import {
  CONSUMER_CREATE_PRICE_CENTS_MAX,
  CONSUMER_CREATE_PRICE_CENTS_MIN,
  CONSUMER_CREATE_STARTS_PER_IP_HOUR_MAX,
  CONSUMER_CREATES_PER_DAY_MAX,
  CONSUMER_CREATES_PER_MONTH_MAX,
  CONSUMER_MIN_GOOGLE_REVIEWS_MAX,
  PRESENTATION_LIMIT_MIN,
  UPDATE_EVERY_VIEWS_MAX,
  normalizeEnrichmentConfig,
} from "../enrich/enrichment-config.ts";
import { funnelLockError, intInRange } from "../enrich/atlas-config-validate.ts";

const GOOGLE_REVIEWS_MAX = ENRICH_FIELD_LIMITS.googleReviews.max;
const INSTAGRAM_MAX = 30;
const SAVE_TOTAL_IMAGES_MAX = ENRICH_FIELD_LIMITS.photos.max;

type Body = {
  enrichmentTriggers?: unknown;
  gatherGoogleImages?: number;
  gatherInstagramDepth?: number;
  gatherInstagramPosts?: number;
  gatherReviews?: number;
  imageVisionEnabled?: boolean;
  analyzeGoogleImages?: number;
  analyzeInstagramImages?: number;
  saveTotalImages?: number;
  saveImagesToStorage?: boolean;
  imageAnalysisPrompt?: string;
  imageSortingPrompt?: string;
  synthesisQuality?: string;
  visionQuality?: string;
  perplexityPreset?: string;
  discoverWebsiteN?: number;
  discoverInstagramN?: number;
  discoverFacebookN?: number;
  discoverOpentableN?: number;
  discoverUbereatsN?: number;
  requestThreshold?: number;
  updateEveryViews?: number;
  reviewsUpdateEveryViews?: number;
  updateFirstAfterViews?: number;
  reviewsUpdateFirstAfterViews?: number;
  enrichEveryViews?: number;
  updateEnabled?: boolean;
  reviewsUpdateEnabled?: boolean;
  createOnOpenConsumer?: boolean;
  createOnOpenAdmin?: boolean;
  consumerCreatesPerDay?: number;
  consumerMinGoogleReviews?: number;
  consumerCreatesPerMonth?: number;
  allowAnyGoogleCategory?: boolean;
  consumerCreatePaid?: boolean;
  consumerCreatePriceCents?: number;
  consumerCreateStartsPerIpHour?: number;
  createFamiliesMax?: number;
  enrichFamiliesMax?: number;
  createPresentationMaxChars?: number;
  enrichPresentationMaxChars?: number;
  createTagsMax?: number;
  enrichTagsMax?: number;
};

// Atlas's field limits (MESITA-4581): body key → stored key and range.
const FIELD_LIMIT_KEYS = [
  ["createFamiliesMax", 1, ENRICH_FIELD_LIMITS.familiesPerPlace.max],
  ["enrichFamiliesMax", 1, ENRICH_FIELD_LIMITS.familiesPerPlace.max],
  ["createPresentationMaxChars", PRESENTATION_LIMIT_MIN, ENRICH_FIELD_LIMITS.description.max],
  ["enrichPresentationMaxChars", PRESENTATION_LIMIT_MIN, ENRICH_FIELD_LIMITS.description.max],
  ["createTagsMax", 0, ENRICH_FIELD_LIMITS.tagsPerPlace.max],
  ["enrichTagsMax", 0, ENRICH_FIELD_LIMITS.tagsPerPlace.max],
] as const;

// Two tiers since MESITA-2126. "high" is still ACCEPTED on write and stored as
// "standard" (same gpt-4o), so an admin build from before the change never 400s
// during the deploy window.
const QUALITY_VALUES = new Set(["efficient", "economy", "standard", "high"]);
// MESITA-3966: one tier. An older console may still send a retired tier; the
// save lands as efficient rather than failing.
const storedQuality = (_q: string): string => "efficient";
const PERPLEXITY_PRESETS = new Set([
  "fast-search",
  "pro-search",
  "deep-research",
  "advanced-deep-research",
]);

export async function writeEnricherSection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const body = ctx.body as Body;
  const expected = requireExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;

  const current = await readAppConfig(
    ctx.admin,
    section.column,
    `${section.column}_read`,
  );
  if (!current.ok) return current.response;

  const next = normalizeEnrichmentConfig(current.row?.[section.column]);
  let funnelTouched = false;
  let blobTouched = false;
  let triggers: unknown | undefined;

  if (body.gatherGoogleImages !== undefined) {
    const n = intInRange(body.gatherGoogleImages, 1, 10);
    if (n === null) return jsonError("gatherGoogleImages must be an integer 1-10", 400);
    next.enrichGatherGoogleImages = n;
    funnelTouched = true;
    blobTouched = true;
  }

  if (body.gatherInstagramDepth !== undefined) {
    const n = intInRange(body.gatherInstagramDepth, 1, INSTAGRAM_MAX);
    if (n === null) {
      return jsonError(`gatherInstagramDepth must be an integer 1-${INSTAGRAM_MAX}`, 400);
    }
    next.enrichGatherInstagramDepth = n;
    funnelTouched = true;
    blobTouched = true;
  }

  if (body.gatherInstagramPosts !== undefined) {
    const n = intInRange(body.gatherInstagramPosts, 1, INSTAGRAM_MAX);
    if (n === null) {
      return jsonError(`gatherInstagramPosts must be an integer 1-${INSTAGRAM_MAX}`, 400);
    }
    next.enrichGatherInstagramPosts = n;
    funnelTouched = true;
    blobTouched = true;
  }

  if (body.gatherReviews !== undefined) {
    const n = intInRange(body.gatherReviews, 0, GOOGLE_REVIEWS_MAX);
    if (n === null) {
      return jsonError(`gatherReviews must be an integer 0-${GOOGLE_REVIEWS_MAX}`, 400);
    }
    next.enrichGatherReviews = n;
    blobTouched = true;
  }

  if (body.imageVisionEnabled !== undefined) {
    if (typeof body.imageVisionEnabled !== "boolean") {
      return jsonError("imageVisionEnabled must be a boolean", 400);
    }
    next.enrichImageVisionEnabled = body.imageVisionEnabled;
    blobTouched = true;
  }

  if (body.saveTotalImages !== undefined) {
    const n = intInRange(body.saveTotalImages, 1, SAVE_TOTAL_IMAGES_MAX);
    if (n === null) {
      return jsonError(`saveTotalImages must be an integer 1-${SAVE_TOTAL_IMAGES_MAX}`, 400);
    }
    next.enrichSaveTotalImages = n;
    funnelTouched = true;
    blobTouched = true;
  }

  if (body.saveImagesToStorage !== undefined) {
    if (typeof body.saveImagesToStorage !== "boolean") {
      return jsonError("saveImagesToStorage must be a boolean", 400);
    }
    next.enrichSaveImagesToStorage = body.saveImagesToStorage;
    blobTouched = true;
  }

  if (body.analyzeGoogleImages !== undefined) {
    const n = intInRange(body.analyzeGoogleImages, 1, 10);
    if (n === null) return jsonError("analyzeGoogleImages must be an integer 1-10", 400);
    next.enrichAnalyzeGoogleImages = n;
    funnelTouched = true;
    blobTouched = true;
  }

  if (body.imageAnalysisPrompt !== undefined) {
    if (typeof body.imageAnalysisPrompt !== "string" || body.imageAnalysisPrompt.length > 4000) {
      return jsonError("imageAnalysisPrompt must be a string up to 4000 chars", 400);
    }
    next.enrichImageAnalysisPrompt = body.imageAnalysisPrompt;
    blobTouched = true;
  }

  if (body.imageSortingPrompt !== undefined) {
    if (typeof body.imageSortingPrompt !== "string" || body.imageSortingPrompt.length > 4000) {
      return jsonError("imageSortingPrompt must be a string up to 4000 chars", 400);
    }
    next.enrichImageSortingPrompt = body.imageSortingPrompt;
    blobTouched = true;
  }

  if (body.analyzeInstagramImages !== undefined) {
    const n = intInRange(body.analyzeInstagramImages, 1, INSTAGRAM_MAX);
    if (n === null) {
      return jsonError(`analyzeInstagramImages must be an integer 1-${INSTAGRAM_MAX}`, 400);
    }
    next.enrichAnalyzeInstagramImages = n;
    funnelTouched = true;
    blobTouched = true;
  }

  if (body.synthesisQuality !== undefined) {
    if (typeof body.synthesisQuality !== "string" || !QUALITY_VALUES.has(body.synthesisQuality)) {
      return jsonError("synthesisQuality must be efficient", 400);
    }
    next.enrichSynthesisQuality = storedQuality(body.synthesisQuality);
    blobTouched = true;
  }

  if (body.visionQuality !== undefined) {
    if (typeof body.visionQuality !== "string" || !QUALITY_VALUES.has(body.visionQuality)) {
      return jsonError("visionQuality must be efficient", 400);
    }
    next.enrichVisionQuality = storedQuality(body.visionQuality);
    blobTouched = true;
  }

  if (body.perplexityPreset !== undefined) {
    if (
      typeof body.perplexityPreset !== "string" ||
      !PERPLEXITY_PRESETS.has(body.perplexityPreset)
    ) {
      return jsonError(
        "perplexityPreset must be fast-search, pro-search, deep-research, or advanced-deep-research",
        400,
      );
    }
    next.enrichPerplexityPreset = body.perplexityPreset;
    blobTouched = true;
  }

  if (body.discoverWebsiteN !== undefined) {
    const n = intInRange(body.discoverWebsiteN, 0, 10);
    if (n === null) return jsonError("discoverWebsiteN must be an integer 0-10", 400);
    next.enrichDiscoverWebsiteN = n;
    blobTouched = true;
  }
  if (body.discoverInstagramN !== undefined) {
    const n = intInRange(body.discoverInstagramN, 0, 10);
    if (n === null) return jsonError("discoverInstagramN must be an integer 0-10", 400);
    next.enrichDiscoverInstagramN = n;
    blobTouched = true;
  }
  if (body.discoverFacebookN !== undefined) {
    const n = intInRange(body.discoverFacebookN, 0, 10);
    if (n === null) return jsonError("discoverFacebookN must be an integer 0-10", 400);
    next.enrichDiscoverFacebookN = n;
    blobTouched = true;
  }
  if (body.discoverOpentableN !== undefined) {
    const n = intInRange(body.discoverOpentableN, 0, 10);
    if (n === null) return jsonError("discoverOpentableN must be an integer 0-10", 400);
    next.enrichDiscoverOpentableN = n;
    blobTouched = true;
  }
  if (body.discoverUbereatsN !== undefined) {
    const n = intInRange(body.discoverUbereatsN, 0, 10);
    if (n === null) return jsonError("discoverUbereatsN must be an integer 0-10", 400);
    next.enrichDiscoverUbereatsN = n;
    blobTouched = true;
  }

  if (body.requestThreshold !== undefined) {
    const n = intInRange(body.requestThreshold, 0, 100);
    if (n === null) return jsonError("requestThreshold must be an integer 0-100", 400);
    next.enrichRequestThreshold = n;
    blobTouched = true;
  }

  if (body.updateFirstAfterViews !== undefined) {
    const n = intInRange(body.updateFirstAfterViews, 0, UPDATE_EVERY_VIEWS_MAX);
    if (n === null) {
      return jsonError(`updateFirstAfterViews must be an integer 0-${UPDATE_EVERY_VIEWS_MAX}`, 400);
    }
    next.updateFirstAfterViews = n;
    blobTouched = true;
  }

  if (body.reviewsUpdateFirstAfterViews !== undefined) {
    const n = intInRange(body.reviewsUpdateFirstAfterViews, 0, UPDATE_EVERY_VIEWS_MAX);
    if (n === null) {
      return jsonError(`reviewsUpdateFirstAfterViews must be an integer 0-${UPDATE_EVERY_VIEWS_MAX}`, 400);
    }
    next.reviewsUpdateFirstAfterViews = n;
    blobTouched = true;
  }

  if (body.enrichEveryViews !== undefined) {
    const n = intInRange(body.enrichEveryViews, 0, UPDATE_EVERY_VIEWS_MAX);
    if (n === null) {
      return jsonError(`enrichEveryViews must be an integer 0-${UPDATE_EVERY_VIEWS_MAX}`, 400);
    }
    next.enrichEveryViews = n;
    blobTouched = true;
  }

  if (body.updateEveryViews !== undefined) {
    const n = intInRange(body.updateEveryViews, 0, UPDATE_EVERY_VIEWS_MAX);
    if (n === null) {
      return jsonError(`updateEveryViews must be an integer 0-${UPDATE_EVERY_VIEWS_MAX}`, 400);
    }
    next.updateEveryViews = n;
    blobTouched = true;
  }

  if (body.reviewsUpdateEveryViews !== undefined) {
    const n = intInRange(body.reviewsUpdateEveryViews, 0, UPDATE_EVERY_VIEWS_MAX);
    if (n === null) {
      return jsonError(`reviewsUpdateEveryViews must be an integer 0-${UPDATE_EVERY_VIEWS_MAX}`, 400);
    }
    next.reviewsUpdateEveryViews = n;
    blobTouched = true;
  }

  for (const key of ["updateEnabled", "reviewsUpdateEnabled"] as const) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "boolean") return jsonError(`${key} must be a boolean`, 400);
    next[key] = body[key];
    blobTouched = true;
  }

  if (body.createOnOpenConsumer !== undefined) {
    if (typeof body.createOnOpenConsumer !== "boolean") {
      return jsonError("createOnOpenConsumer must be a boolean", 400);
    }
    next.enrichCreateOnOpenConsumer = body.createOnOpenConsumer;
    blobTouched = true;
  }
  if (body.createOnOpenAdmin !== undefined) {
    if (typeof body.createOnOpenAdmin !== "boolean") {
      return jsonError("createOnOpenAdmin must be a boolean", 400);
    }
    next.enrichCreateOnOpenAdmin = body.createOnOpenAdmin;
    blobTouched = true;
  }
  if (body.consumerCreatesPerDay !== undefined) {
    const n = intInRange(body.consumerCreatesPerDay, 1, CONSUMER_CREATES_PER_DAY_MAX);
    if (n === null) {
      return jsonError(
        `consumerCreatesPerDay must be an integer 1-${CONSUMER_CREATES_PER_DAY_MAX}`,
        400,
      );
    }
    next.enrichConsumerCreatesPerDay = n;
    blobTouched = true;
  }
  if (body.consumerMinGoogleReviews !== undefined) {
    const n = intInRange(body.consumerMinGoogleReviews, 0, CONSUMER_MIN_GOOGLE_REVIEWS_MAX);
    if (n === null) {
      return jsonError(
        `consumerMinGoogleReviews must be an integer 0-${CONSUMER_MIN_GOOGLE_REVIEWS_MAX}`,
        400,
      );
    }
    next.enrichConsumerMinGoogleReviews = n;
    blobTouched = true;
  }
  if (body.consumerCreatesPerMonth !== undefined) {
    const n = intInRange(body.consumerCreatesPerMonth, 1, CONSUMER_CREATES_PER_MONTH_MAX);
    if (n === null) {
      return jsonError(
        `consumerCreatesPerMonth must be an integer 1-${CONSUMER_CREATES_PER_MONTH_MAX}`,
        400,
      );
    }
    next.enrichConsumerCreatesPerMonth = n;
    blobTouched = true;
  }
  if (body.allowAnyGoogleCategory !== undefined) {
    if (typeof body.allowAnyGoogleCategory !== "boolean") {
      return jsonError("allowAnyGoogleCategory must be a boolean", 400);
    }
    next.enrichAllowAnyGoogleCategory = body.allowAnyGoogleCategory;
    blobTouched = true;
  }
  if (body.consumerCreatePaid !== undefined) {
    if (typeof body.consumerCreatePaid !== "boolean") {
      return jsonError("consumerCreatePaid must be a boolean", 400);
    }
    next.enrichConsumerCreatePaid = body.consumerCreatePaid;
    blobTouched = true;
  }
  if (body.consumerCreatePriceCents !== undefined) {
    const n = intInRange(body.consumerCreatePriceCents, CONSUMER_CREATE_PRICE_CENTS_MIN, CONSUMER_CREATE_PRICE_CENTS_MAX);
    if (n === null) {
      return jsonError(
        `consumerCreatePriceCents must be an integer ${CONSUMER_CREATE_PRICE_CENTS_MIN}-${CONSUMER_CREATE_PRICE_CENTS_MAX}`,
        400,
      );
    }
    next.enrichConsumerCreatePriceCents = n;
    blobTouched = true;
  }
  if (body.consumerCreateStartsPerIpHour !== undefined) {
    const n = intInRange(body.consumerCreateStartsPerIpHour, 1, CONSUMER_CREATE_STARTS_PER_IP_HOUR_MAX);
    if (n === null) {
      return jsonError(
        `consumerCreateStartsPerIpHour must be an integer 1-${CONSUMER_CREATE_STARTS_PER_IP_HOUR_MAX}`,
        400,
      );
    }
    next.enrichConsumerCreateStartsPerIpHour = n;
    blobTouched = true;
  }

  for (const [key, min, max] of FIELD_LIMIT_KEYS) {
    if (body[key] === undefined) continue;
    const n = intInRange(body[key], min, max);
    if (n === null) return jsonError(`${key} must be an integer ${min}-${max}`, 400);
    next[key] = n;
    blobTouched = true;
  }

  if (funnelTouched) {
    const lockErr = funnelLockError(
      next.enrichGatherGoogleImages,
      next.enrichGatherInstagramDepth,
      next.enrichGatherInstagramPosts,
      next.enrichAnalyzeGoogleImages,
      next.enrichAnalyzeInstagramImages,
      next.enrichSaveTotalImages,
    );
    if (lockErr) return jsonError(lockErr, 400);
  }

  if (body.enrichmentTriggers !== undefined) {
    if (body.enrichmentTriggers === null || typeof body.enrichmentTriggers !== "object") {
      return jsonError("enrichmentTriggers must be an object", 400);
    }
    triggers = normalizeEnrichmentTriggers(body.enrichmentTriggers);
  }

  if (!blobTouched && triggers === undefined) {
    return jsonError("Nothing to update", 400);
  }

  const patch: Record<string, unknown> = { updated_by: ctx.userId };
  if (blobTouched) patch[section.column] = next;
  if (triggers !== undefined) patch.enrichment_triggers = triggers;

  const saved = await writeAppConfig(
    ctx.admin,
    patch,
    `${section.column}, enrichment_triggers, updated_at`,
    "settings_update",
    { expectedUpdatedAt: expected.stamp },
  );
  if (!saved.ok) return saved.response;

  return jsonOk({
    enrichmentTriggers: normalizeEnrichmentTriggers(
      saved.row.enrichment_triggers ?? null,
    ),
    ...normalizeEnrichmentConfig(saved.row[section.column]),
    updatedAt: saved.row.updated_at,
  });
}

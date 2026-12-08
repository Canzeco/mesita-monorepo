// DEFAULT_IMAGE_*_PROMPT: twin of render/src/images.ts, pinned by render-twins.test.ts.
// Crenup (enricher) knobs: app_config.enrichment_config (MESITA-1248).
//
// Folds the 20 leftover atlas_* scalar columns into one jsonb, matching the
// whole-blob-per-domain pattern (discovery_config, reservations_config, …).
// Wire camelCase is unchanged — admin-config-get and the `enricher`
// section of admin-config-update still speak enrichGatherGoogleImages etc.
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
  "You are screening one photo for the gallery of a restaurant, bar, café or club in an app where people decide where to go out. One test decides everything: does this photo show what being there is like?\n\nAnswer in exactly this format, nothing else:\n\nVERDICT: white | gray | black\nKIND: room | outdoor | bar | detail | sign | crowd | friends | selfie | dancing-music | dish | spread | drink | facade | staff | other\nWHY: for gray or black, the rule that applies, in a few words; for white, \"-\"\nQUALITY: 1 to 5 (sharpness, light, framing, how much it makes you want to go)\nLIGHT: day | night | dark\nSHAPE: square | wide | tall\nNAMED: yes | no (the place's own name is readable on a real sign, neon or facade in the photo)\nSHOWS: one sentence, at most 25 words, on what is in the photo.\n\nWHITE, it clearly shows being there:\n- The room with its ambience, full or empty, when it is lit and styled.\n- A terrace, rooftop, garden or view.\n- The bar.\n- The detail that makes the place unique: a mural, a ceiling, lamps.\n- A real sign or neon with the place's name, photographed in the place.\n- The facade or entrance when the place's name is readable on it and the photo is well lit and framed.\n- A full room or a busy bar.\n- Friends laughing, talking or toasting.\n- A group celebrating.\n- A selfie or group selfie with the place visible behind.\n- People dancing, or live music seen as part of the room.\n- A dish, a table of shared dishes, or a drink that looks appetizing.\n\nGRAY, a real photo of the place that depends on context:\n- Dark and moody, but the room can still be read.\n- The facade or entrance with no readable name, or poorly shot.\n- A chef, bartender or waiter at work in the place.\n- A good photo with a small logo or watermark in a corner.\n- Black and white or filtered, with the place still readable.\n- Children as part of a family table, not close up.\n- Seasonal decor that will go out of date.\n- A staff team photo.\n- A plain, ordinary photo of food or of the room: real, but not appealing.\n\nBLACK, never shown:\n- A flyer, poster or announcement of an event, a DJ, an artist or a guest.\n- A promo, a price or an offer.\n- Any text, date or hashtag drawn over a photo, even when the photo underneath is good.\n- A menu or a price board.\n- A logo or brand card that is a graphic, not a photo.\n- A screenshot, a meme, a repost or a collage.\n- A posed promo portrait of one person.\n- A face close-up or selfie where the place cannot be seen.\n- A dead room: chairs on tables, closed, under construction.\n- Back of house, a bathroom, a parking lot, or a street without the place.\n- Packaging or delivery bags, or a product on a plain background.\n- Blurry, crooked, or so dark you cannot tell what it is.\n- Anything that is not this kind of place, its food, its drinks or its guests.\n\nRules for the hard cases:\n- People are white when they are guests enjoying themselves in the place, and black when the photo is an ad or a portrait.\n- Text that exists in the real world (a neon, a sign, a printed cup) is fine. Text added on top of the image is black.\n- When unsure between white and gray, say gray. When unsure between gray and black, say gray, unless there is added text: added text is always black.";
export const DEFAULT_IMAGE_SORTING_PROMPT =
  "You are ordering the photo gallery of one restaurant, bar, café or club for an app where people decide where to go out. The guest's question is \"do I want to be there tonight?\". You cannot see the photos. Each one was screened and comes as a tagged description: VERDICT (white, gray or black), KIND, WHY, QUALITY (1 to 5), LIGHT, SHAPE, NAMED and SHOWS.\n\nFirst, read all the descriptions and work out what kind of place this is: a club or nightlife bar, a restaurant, a café or brunch spot, or a food-first spot (a taquería, a bakery, a stand). The kind of place changes what leads.\n\nThen order every photo, best first:\n\n1. Tiers. Every white comes before every gray, and every gray before every black. Inside a tier, higher QUALITY comes first. A description with no tags, or \"(no description)\", goes with the grays, at their end. Rule 2 overrides the tiers for the first photo only.\n\n2. The first photo says this place, not any place: a guest should recognise it on arrival. Lead with the best NAMED yes photo of KIND sign, facade, room, outdoor or bar with QUALITY 4 or 5, even when it is gray. Otherwise lead with KIND room, outdoor, bar or crowd, highest QUALITY: for a club or nightlife bar prefer a full room at night, for a café or brunch spot the room in daylight. A dish, spread or drink leads only when no photo shows the place, even at a food-first spot: a plate of tacos looks the same everywhere. A selfie or a detail never leads.\n\n3. The next five tell the whole story: the place, the people enjoying it, and the food or drink. Use what the set has, and never put more than two of the same KIND in a row. Photos of people having a good time together (crowd, friends, selfie, dancing-music) are as valuable as the room and the food. Do not push them down. At a food-first spot, the best dish comes second.\n\n4. Repeats. When two photos show the same dish, the same angle or the same moment, keep the better one in place and send the other to the end of its tier.\n\n5. Food. After the three best dish, spread or drink photos, further ones go to the end of the whites, unless this is a food-first spot.\n\n6. Grays depend on the place:\n- Dark and moody is good for a club or bar, weak for a café.\n- A daylight room is good for a café or brunch spot, weak for a club.\n- At most one facade, one staff photo and one seasonal photo before the end of the grays.\n- Children in a family scene are fine for a family place, and last among the grays anywhere else.\n\n7. Ties. Between two photos that are otherwise equal for the first position, prefer SHAPE square, because the app shows the first photo in a square tile. This never outweighs any rule above.\n\n8. Blacks go last, in any order.";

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
   * New places one signed-in guest may preview on the Add sheet per rolling
   * 24 h (each preview is one Google Details call; create-quota.ts). Admin
   * label "Guest previews per day". How many places an account may add FREE
   * in a day is the limit places_added_per_account_day (MESITA-5764); paid and
   * Business adds take no slot (MESITA-6299, MESITA-6308). 1000 while
   * in test mode — lower it before launch.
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
   * (consumer-place-create-start); consumer-place-create answers 402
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

// Read + normalize app_config.enrichment_config (row id=1). A missing row
// yields the defaults; a read ERROR does not: the result says so, and a
// money or quota caller fails closed on it instead of charging or counting by
// code defaults the operator may have changed. The select is a single string
// LITERAL on purpose: supabase-js infers the row type only from a literal
// argument.
export async function readEnrichmentConfig(
  admin: SupabaseClient,
): Promise<{ ok: true; config: EnrichmentConfig } | { ok: false; error: string }> {
  const { data, error } = await admin
    .from("app_config")
    .select("enrichment_config")
    .eq("id", 1)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  return {
    ok: true,
    config: normalizeEnrichmentConfig(
      (data as { enrichment_config?: unknown } | null)?.enrichment_config,
    ),
  };
}

/** For callers whose wrong default is harmless (a limit on a prompt, a read
 *  screen): a read error is logged and the defaults answer. */
export async function loadEnrichmentConfig(
  admin: SupabaseClient,
): Promise<EnrichmentConfig> {
  const read = await readEnrichmentConfig(admin);
  if (read.ok) return read.config;
  console.error(`[enrichment-config] read failed, using defaults: ${read.error}`);
  return DEFAULT_ENRICHMENT_CONFIG;
}

/** For money and quota callers (price, paid switch, preview meter): a read
 *  error throws, so the request fails instead of using defaults. */
export async function loadEnrichmentConfigStrict(
  admin: SupabaseClient,
): Promise<EnrichmentConfig> {
  const read = await readEnrichmentConfig(admin);
  if (!read.ok) throw new Error(`enrichment_config read failed: ${read.error}`);
  return read.config;
}

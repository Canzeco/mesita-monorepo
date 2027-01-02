// _shared/admin/config-section-enricher.ts — the `enricher` section's write.
//
// Was admin-web-update-enricher-config (MESITA-1724 collapse). Partial-update
// of the Enricher research knobs on app_config.enrichment_config (MESITA-1248
// fold of the leftover atlas_* scalars), written from the admin console's
// Crenup → Configuration page. Each field is optional; only the keys present in
// the body are merged, so the UI can save one control at a time — which is why
// this section merges per key instead of rebuilding the whole blob.
// The knobs arrive FLAT on the body, not under `config`.
//
//   gatherGoogleImages (1–10)
//   gatherInstagramDepth (1–30, download)
//   analyzeGoogleImages (1–10, ≤ gatherGoogleImages) /
//     analyzeInstagramImages (1–30, ≤ gatherInstagramDepth)
//   saveTotalImages (1–10, ≤ analyzeGoogle + analyzeInstagram)
//   saveImagesToStorage (boolean)
//   discover{Website,Instagram,Facebook,Opentable,Ubereats}N (0–10)
//   imageAnalysisPrompt / imageSortingPrompt
//   createOnOpenConsumer / createOnOpenAdmin (boolean, MESITA-2298)
//   consumerCreatesPerDay (1–10000, MESITA-2376): the Add sheet's previews per day
//   allowAnyGoogleCategory (boolean, every app): the Create type gates (MESITA-4681)
//   consumerCreatePaid (boolean), consumerCreateStartsPerIpHour (1–100): paid adds (MESITA-5180)
//   createFamiliesMax / enrichFamiliesMax (1–7), createPresentationMaxChars /
//     enrichPresentationMaxChars (200–2000), createTagsMax / enrichTagsMax
//     (0–20): Categories's limits (MESITA-4581)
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
  CONSUMER_CREATE_STARTS_PER_IP_HOUR_MAX,
  CONSUMER_CREATES_PER_DAY_MAX,
  PRESENTATION_LIMIT_MIN,
  UPDATE_EVERY_VIEWS_MAX,
  normalizeEnrichmentConfig,
} from "../enrich/enrichment-config.ts";
import { funnelLockError, intInRange } from "../enrich/enrich-config-validate.ts";

const INSTAGRAM_MAX = 30;
const SAVE_TOTAL_IMAGES_MAX = ENRICH_FIELD_LIMITS.photos.max;

type Config = ReturnType<typeof normalizeEnrichmentConfig>;
type KeyOf<T> = { [K in keyof Config]: Config[K] extends T ? K : never }[keyof Config];

/** One setting the page saves: its key on the body, the key it is stored
 *  under, what it accepts, and the refusal in words. */
type Knob = {
  key: string;
  to: keyof Config;
  accepts: (sent: unknown) => boolean;
  must: string;
  /** One of the picture counts that bound each other (funnelLockError). */
  funnel?: boolean;
};

const count = (key: string, to: KeyOf<number>, min: number, max: number): Knob => ({
  key,
  to,
  accepts: (sent) => intInRange(sent, min, max) !== null,
  must: `must be an integer ${min}-${max}`,
});
const funnel = (key: string, to: KeyOf<number>, max: number): Knob => ({ ...count(key, to, 1, max), funnel: true });
const flag = (key: string, to: KeyOf<boolean>): Knob => ({
  key,
  to,
  accepts: (sent) => typeof sent === "boolean",
  must: "must be a boolean",
});
const prompt = (key: string, to: KeyOf<string>): Knob => ({
  key,
  to,
  accepts: (sent) => typeof sent === "string" && sent.length <= 4000,
  must: "must be a string up to 4000 chars",
});

const PERPLEXITY_PRESETS = new Set([
  "fast-search",
  "pro-search",
  "deep-research",
  "advanced-deep-research",
]);

/** Every setting, in the order they are checked: the first refusal answers. */
const KNOBS: Knob[] = [
  funnel("gatherGoogleImages", "enrichGatherGoogleImages", 10),
  funnel("gatherInstagramDepth", "enrichGatherInstagramDepth", INSTAGRAM_MAX),
  flag("imageVisionEnabled", "enrichImageVisionEnabled"),
  funnel("saveTotalImages", "enrichSaveTotalImages", SAVE_TOTAL_IMAGES_MAX),
  flag("saveImagesToStorage", "enrichSaveImagesToStorage"),
  funnel("analyzeGoogleImages", "enrichAnalyzeGoogleImages", 10),
  prompt("imageAnalysisPrompt", "enrichImageAnalysisPrompt"),
  prompt("imageSortingPrompt", "enrichImageSortingPrompt"),
  funnel("analyzeInstagramImages", "enrichAnalyzeInstagramImages", INSTAGRAM_MAX),
  {
    key: "perplexityPreset",
    to: "enrichPerplexityPreset",
    accepts: (sent) => typeof sent === "string" && PERPLEXITY_PRESETS.has(sent),
    must: "must be fast-search, pro-search, deep-research, or advanced-deep-research",
  },
  count("discoverWebsiteN", "enrichDiscoverWebsiteN", 0, 10),
  count("discoverInstagramN", "enrichDiscoverInstagramN", 0, 10),
  count("discoverFacebookN", "enrichDiscoverFacebookN", 0, 10),
  count("discoverOpentableN", "enrichDiscoverOpentableN", 0, 10),
  count("discoverUbereatsN", "enrichDiscoverUbereatsN", 0, 10),
  count("updateFirstAfterViews", "updateFirstAfterViews", 0, UPDATE_EVERY_VIEWS_MAX),
  count("reviewsUpdateFirstAfterViews", "reviewsUpdateFirstAfterViews", 0, UPDATE_EVERY_VIEWS_MAX),
  count("enrichEveryViews", "enrichEveryViews", 0, UPDATE_EVERY_VIEWS_MAX),
  count("updateEveryViews", "updateEveryViews", 0, UPDATE_EVERY_VIEWS_MAX),
  count("reviewsUpdateEveryViews", "reviewsUpdateEveryViews", 0, UPDATE_EVERY_VIEWS_MAX),
  flag("updateEnabled", "updateEnabled"),
  flag("reviewsUpdateEnabled", "reviewsUpdateEnabled"),
  flag("createOnOpenConsumer", "enrichCreateOnOpenConsumer"),
  flag("createOnOpenAdmin", "enrichCreateOnOpenAdmin"),
  count("consumerCreatesPerDay", "enrichConsumerCreatesPerDay", 1, CONSUMER_CREATES_PER_DAY_MAX),
  flag("allowAnyGoogleCategory", "enrichAllowAnyGoogleCategory"),
  flag("consumerCreatePaid", "enrichConsumerCreatePaid"),
  count("consumerCreateStartsPerIpHour", "enrichConsumerCreateStartsPerIpHour", 1, CONSUMER_CREATE_STARTS_PER_IP_HOUR_MAX),
  // Categories's limits (MESITA-4581).
  count("createFamiliesMax", "createFamiliesMax", 1, ENRICH_FIELD_LIMITS.familiesPerPlace.max),
  count("enrichFamiliesMax", "enrichFamiliesMax", 1, ENRICH_FIELD_LIMITS.familiesPerPlace.max),
  count("createPresentationMaxChars", "createPresentationMaxChars", PRESENTATION_LIMIT_MIN, ENRICH_FIELD_LIMITS.description.max),
  count("enrichPresentationMaxChars", "enrichPresentationMaxChars", PRESENTATION_LIMIT_MIN, ENRICH_FIELD_LIMITS.description.max),
  count("createTagsMax", "createTagsMax", 0, ENRICH_FIELD_LIMITS.tagsPerPlace.max),
  count("enrichTagsMax", "enrichTagsMax", 0, ENRICH_FIELD_LIMITS.tagsPerPlace.max),
];

export async function writeEnricherSection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const body = ctx.body as Record<string, unknown>;
  const expected = requireExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;

  const current = await readAppConfig(
    ctx.admin,
    section.column,
    `${section.column}_read`,
  );
  if (!current.ok) return current.response;

  const next = normalizeEnrichmentConfig(current.row?.[section.column]);
  const sent = KNOBS.filter(({ key }) => body[key] !== undefined);
  for (const { key, accepts, must } of sent) {
    if (!accepts(body[key])) return jsonError(`${key} ${must}`, 400);
  }
  Object.assign(next, Object.fromEntries(sent.map(({ key, to }) => [to, body[key]])));

  if (sent.some((knob) => knob.funnel)) {
    const lockErr = funnelLockError(
      next.enrichGatherGoogleImages,
      next.enrichGatherInstagramDepth,
      next.enrichAnalyzeGoogleImages,
      next.enrichAnalyzeInstagramImages,
      next.enrichSaveTotalImages,
    );
    if (lockErr) return jsonError(lockErr, 400);
  }

  let triggers: unknown | undefined;
  if (body.enrichmentTriggers !== undefined) {
    if (body.enrichmentTriggers === null || typeof body.enrichmentTriggers !== "object") {
      return jsonError("enrichmentTriggers must be an object", 400);
    }
    triggers = normalizeEnrichmentTriggers(body.enrichmentTriggers);
  }

  if (sent.length === 0 && triggers === undefined) {
    return jsonError("Nothing to update", 400);
  }

  const patch: Record<string, unknown> = { updated_by: ctx.userId };
  if (sent.length > 0) patch[section.column] = next;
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

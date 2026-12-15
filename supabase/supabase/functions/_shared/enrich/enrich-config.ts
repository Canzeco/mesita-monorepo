// Enricher pipeline: run-time config + shared types.
//
// Every knob lives in app_config.enrichment_config (MESITA-1248 fold of the
// leftover atlas_* scalars), the model in models_config.enricher, and both
// are read at run time — the DB is the single source of truth; callers never
// pass overrides.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { loadModelsConfig } from "../core/models-config.ts";
import { loadEnrichmentConfig } from "./enrichment-config.ts";
import { ENRICH_FIELD_LIMITS } from "./enrich-field-limits.ts";
import { safeParseJson } from "../core/parse-utils.ts";
import { openaiParams } from "../integrations/openai/openai-params.ts";

export const OPENAI_URL = "https://api.openai.com/v1/chat/completions";

type OpenAIChatMessage = { role: "system" | "user" | "assistant"; content: string };

/** One chat completion, tagged. `ok: false` carries the HTTP status and body
 *  (status null when the call threw). `parsed` is set only for `json` calls:
 *  safeParseJson of the content, null when it is not a JSON object. */
type OpenAIChatResult =
  | { ok: true; status: number; content: string; parsed?: unknown }
  | { ok: false; status: number | null; errorBody?: string; error?: unknown };

/** How long a chat completion may take when the caller sets no signal. */
const OPENAI_TIMEOUT_MS = 90_000;

/**
 * POST one OpenAI chat completion. Never throws: every failure comes back as
 * `ok: false`, so each caller keeps its own fallback. `json` asks for a JSON
 * object (`response_format`) and parses it.
 */
export async function openaiChat(opts: {
  key: string;
  model: string;
  messages: OpenAIChatMessage[];
  temperature?: number;
  maxTokens?: number;
  json?: boolean;
  signal?: AbortSignal;
}): Promise<OpenAIChatResult> {
  try {
    const r = await fetch(OPENAI_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: opts.model,
        ...openaiParams(opts.model, { temperature: opts.temperature, maxTokens: opts.maxTokens }),
        ...(opts.json ? { response_format: { type: "json_object" } } : {}),
        messages: opts.messages,
      }),
      // No caller signal: cut the call off rather than hold the function open.
      signal: opts.signal ?? AbortSignal.timeout(OPENAI_TIMEOUT_MS),
    });
    if (!r.ok) {
      const errorBody = await r.text().catch(() => "");
      return { ok: false, status: r.status, errorBody };
    }
    const data = (await r.json()) as { choices?: { message?: { content?: unknown } }[] };
    const raw = data.choices?.[0]?.message?.content;
    const content = typeof raw === "string" ? raw : "";
    return opts.json
      ? { ok: true, status: r.status, content, parsed: safeParseJson(content) }
      : { ok: true, status: r.status, content };
  } catch (error) {
    return { ok: false, status: null, error };
  }
}

// The Enricher's model is the Models page's (models_config.enricher.model,
// read by loadModelsConfig) for every step: photo descriptions, the image
// sort, the Description synthesis and the families re-pick (MESITA-6529). No
// step carries its own literal; the code default is DEFAULT_MODELS_CONFIG's.

// Presentation ceiling (ENRICH_FIELD_LIMITS.description) and the length the
// Description step asks for (MESITA-2955, Pato: "around 1500 chars"). The
// target sits 500 under the ceiling so a long reply still fits and the cap
// rarely cuts a sentence. 1,500 characters is about 250 words.
export const ENRICH_DESCRIPTION_MAX = ENRICH_FIELD_LIMITS.description.max;
export const ENRICH_DESCRIPTION_TARGET_CHARS = 1500;
export const ENRICH_DESCRIPTION_TARGET_WORDS = 250;

export type EnrichConfig = {
  /** models_config.enricher.model: the one model every Enricher step runs. */
  enricherModel: string;
  // The stored tier knobs (one tier, efficient, MESITA-3966). They pick
  // no model; the Models page's enricher model does (MESITA-6529).
  synthesisQuality: string;
  visionQuality: string;
  // Admin "Search model" knob — the Perplexity Agent PRESET used for S2 (SERP
  // summary) and S3 (channel discovery / link validation). Bundles model + step
  // budget + search depth; fast-search | pro-search | deep-research |
  // advanced-deep-research (default pro-search).
  perplexityPreset: string;
  // GATHER caps — how many to PULL per source before anything else.
  gatherGoogleImages: number;
  // Instagram: DEPTH = newest posts pulled. POSTS (likes-keep) follows vision Y
  // from Crenup (≤ depth). Google photos already come best-first — no likes step.
  gatherInstagramDepth: number;
  // Per-source Firecrawl Search candidate counts for link discovery (S3).
  // Keyed by ChannelField-ish source name; 0 disables a source.
  discoverCandidates: {
    website_url: number;
    instagram_url: number;
    facebook_url: number;
    opentable_url: number;
    uber_eats_url: number;
  };
  // SAVE cap — final count persisted, SOURCE-INDEPENDENT, after analyze + sort.
  saveTotalImages: number;
  // S6 gate — mirror the selected gallery into Supabase Storage. When false the
  // pipeline skips the upload and photos render from their source URLs only.
  saveImagesToStorage: boolean;
  visionEnabled: boolean;
  // ANALYZE caps — how many gathered images per source go to vision.
  analyzeGoogleImages: number;
  analyzeInstagramImages: number;
  imageAnalysisPrompt: string;
  imageSortingPrompt: string;
};

// Read the Crenup admin knobs from app_config.enrichment_config (row id=1).
export async function loadEnrichConfig(admin: SupabaseClient): Promise<EnrichConfig> {
  const [blob, models] = await Promise.all([loadEnrichmentConfig(admin), loadModelsConfig(admin)]);

  return {
    enricherModel: models.enricherModel,
    synthesisQuality: blob.enrichSynthesisQuality,
    visionQuality: blob.enrichVisionQuality,
    perplexityPreset: blob.enrichPerplexityPreset,
    gatherGoogleImages: blob.enrichGatherGoogleImages,
    gatherInstagramDepth: blob.enrichGatherInstagramDepth,
    discoverCandidates: {
      website_url: blob.enrichDiscoverWebsiteN,
      instagram_url: blob.enrichDiscoverInstagramN,
      facebook_url: blob.enrichDiscoverFacebookN,
      opentable_url: blob.enrichDiscoverOpentableN,
      uber_eats_url: blob.enrichDiscoverUbereatsN,
    },
    saveTotalImages: blob.enrichSaveTotalImages,
    saveImagesToStorage: blob.enrichSaveImagesToStorage,
    visionEnabled: blob.enrichImageVisionEnabled,
    analyzeGoogleImages: blob.enrichAnalyzeGoogleImages,
    analyzeInstagramImages: blob.enrichAnalyzeInstagramImages,
    imageAnalysisPrompt: blob.enrichImageAnalysisPrompt,
    imageSortingPrompt: blob.enrichImageSortingPrompt,
  };
}

"use server";

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import type { SynthesisQuality } from "@/lib/synthesis-quality";

// ─── Settings read ─────────────────────────────────────────────────────────

// Perplexity Agent preset — the "search model" for the Enricher's function 3
// (the Scout, the SERP Summary) + function 4 (the Resolver, channel link discovery,
// which grounds on function 3's text). Mirrors the Perplexity Agent API
// preset names (docs.perplexity.ai/docs/agent-api/presets).
export type PerplexityPreset =
  | "fast-search"
  | "pro-search"
  | "deep-research"
  | "advanced-deep-research";

// ─── Crenup prompts (read-only) ────────────────────────────────────────────
// The prompt TEXT is CODE-DEFINED in supabase `_shared/enrich/crenup-prompts.ts`,
// which imports the very constants the pipeline sends, and arrives as
// `crenupPromptsMeta`. The console keeps no copy — a second copy drifts the
// first time someone edits the real prompt.
//
// Read-only on purpose: these are not `app_config` knobs. Editing one live
// needs validation, versioning and an empty-prompt guard.

export type CrenupPrompt = {
  key: string;
  /** Which Crenup function owns this prompt; null when it runs inside another. */
  fn: string | null;
  /** "Scout" | "Resolver" — null when the step has no named agent. */
  agent: string | null;
  label: string;
  vendor: string;
  vendorNote: string;
  writes: string;
  instructions: string;
  input: string;
};

type AtlasConfigResponse = {
  enrichGatherGoogleImages: number;
  enrichGatherInstagramDepth: number;
  enrichGatherInstagramPosts: number;
  enrichGatherReviews: number;
  enrichImageVisionEnabled: boolean;
  enrichAnalyzeGoogleImages: number;
  enrichImageAnalysisPrompt: string;
  enrichImageSortingPrompt: string;
  enrichAnalyzeInstagramImages: number;
  enrichSaveTotalImages: number;
  enrichSaveImagesToStorage: boolean;
  enrichSynthesisQuality: SynthesisQuality;
  enrichVisionQuality: SynthesisQuality;
  enrichPerplexityPreset: PerplexityPreset;
  enrichDiscoverWebsiteN: number;
  enrichDiscoverInstagramN: number;
  enrichDiscoverFacebookN: number;
  enrichDiscoverOpentableN: number;
  enrichDiscoverUbereatsN: number;
  enrichRequestThreshold: number;
  updateEveryViews: number;
  /** Update Reviews every N views (MESITA-3159); 0 = off. */
  reviewsUpdateEveryViews: number;
  /** Fast Update / Deep Update on/off (MESITA-5288); missing = on. */
  updateEnabled?: boolean;
  reviewsUpdateEnabled?: boolean;
  /** First after N views (MESITA-3934). */
  updateFirstAfterViews?: number;
  reviewsUpdateFirstAfterViews?: number;
  /** Deep Enrich then every M views; 0 = never again. */
  enrichEveryViews?: number;
  enrichCreateOnOpenConsumer: boolean;
  enrichCreateOnOpenAdmin: boolean;
  enrichConsumerCreatesPerDay: number;
  enrichConsumerMinGoogleReviews?: number;
  enrichConsumerCreatesPerMonth?: number;
  enrichAllowAnyGoogleCategory?: boolean;
  /** Paid Add (MESITA-5180). Optional: an older EF omits them. */
  enrichConsumerCreatePaid?: boolean;
  enrichConsumerCreatePriceCents?: number;
  enrichConsumerCreateStartsPerIpHour?: number;
  updatedAt: string | null;
};

type SettingsResponse = AtlasConfigResponse & { crenupPromptsMeta: CrenupPrompt[] };

type GetSettingsResult = ActionResult<{ data: SettingsResponse }>;

export async function getAtlasSettings(): Promise<GetSettingsResult> {
  const r = await efInvoke<SettingsResponse>("admin-config-get", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: r.data };
}

// ─── Enricher pipeline config ──────────────────────────────────────────────

type UpdateAtlasConfigResult = ActionResult<{ data: AtlasConfigResponse }>;

// Partial update — pass only the fields you want to change. The `enricher`
// section takes its knobs FLAT on the body, not under `config`, which is why
// the patch is spread rather than nested. `expectedUpdatedAt` is the
// `updatedAt` the page loaded (or its last save answered): the server refuses
// a save without it, or with one someone saved past, with 409 "reload" and
// writes nothing (MESITA-5979).
export async function updateAtlasConfig(patch: {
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
  synthesisQuality?: SynthesisQuality;
  visionQuality?: SynthesisQuality;
  perplexityPreset?: PerplexityPreset;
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
}, expectedUpdatedAt: string | null): Promise<UpdateAtlasConfigResult> {
  const r = await efInvoke<AtlasConfigResponse>(
    "admin-config-update",
    { section: "enricher", ...patch, expectedUpdatedAt },
  );
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: r.data };
}

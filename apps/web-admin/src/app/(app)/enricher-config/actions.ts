"use server";

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";

// ─── Settings read ─────────────────────────────────────────────────────────

// Perplexity Agent preset — the "search model" for the Enricher's step 2 Serp
// (the SERP Summary) and step 3 Links (channel link discovery, which grounds
// on Serp's text), on the ladder 0 Seed → 1 Details → 2 Serp → 3 Links. Mirrors the Perplexity Agent API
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

export type EnrichConfigResponse = {
  enrichGatherGoogleImages: number;
  enrichGatherInstagramDepth: number;
  enrichImageVisionEnabled: boolean;
  enrichAnalyzeGoogleImages: number;
  enrichImageAnalysisPrompt: string;
  enrichImageSortingPrompt: string;
  enrichAnalyzeInstagramImages: number;
  enrichSaveTotalImages: number;
  enrichSaveImagesToStorage: boolean;
  enrichPerplexityPreset: PerplexityPreset;
  enrichDiscoverWebsiteN: number;
  enrichDiscoverInstagramN: number;
  enrichDiscoverFacebookN: number;
  enrichDiscoverOpentableN: number;
  enrichDiscoverUbereatsN: number;
  updateEveryViews: number;
  /** Update Reviews every N views (MESITA-3159); 0 = off. */
  reviewsUpdateEveryViews: number;
  /** Fast Update / Deep Update on/off (MESITA-5288); missing = on. */
  updateEnabled?: boolean;
  reviewsUpdateEnabled?: boolean;
  /** First after N views (MESITA-3934). */
  updateFirstAfterViews?: number;
  reviewsUpdateFirstAfterViews?: number;
  /** Rebuild every M views after the build; 0 = never again. */
  enrichEveryViews?: number;
  enrichCreateOnOpenConsumer: boolean;
  enrichCreateOnOpenAdmin: boolean;
  enrichConsumerCreatesPerDay: number;
  enrichAllowAnyGoogleCategory?: boolean;
  /** Paid Add (MESITA-5180). Optional: an older EF omits them. */
  enrichConsumerCreatePaid?: boolean;
  enrichConsumerCreateStartsPerIpHour?: number;
  updatedAt: string | null;
};

/** One model Mesita runs, as admin-config-get reads it (MESITA-7327). */
export type ModelRow = { job: string; model: string; set: "stored" | "code" };

type SettingsResponse = EnrichConfigResponse & { crenupPromptsMeta: CrenupPrompt[]; modelsMeta?: ModelRow[]; runSpend?: RunSpend | { error: string } };

type GetSettingsResult = ActionResult<{ data: SettingsResponse }>;

/** What the last 30 days of builds cost, as Render recorded it (MESITA-7329). */
export type RunSpend = {
  days: number;
  runs: number;
  succeeded: number;
  totalUsd: number;
  avgSucceededUsd: number | null;
  byTrigger: { trigger: string; runs: number; totalUsd: number }[];
  partial: boolean;
};

/** `withRunSpend` is the Cost page's: the other pages never pay for that read. */
export async function getEnrichSettings(withRunSpend = false): Promise<GetSettingsResult> {
  const r = await efInvoke<SettingsResponse>("admin-config-get", withRunSpend ? { runSpend: true } : {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: r.data };
}

// ─── Enricher pipeline config ──────────────────────────────────────────────

type UpdateEnrichConfigResult = ActionResult<{ data: EnrichConfigResponse }>;

// Partial update — pass only the fields you want to change. The `enricher`
// section takes its knobs FLAT on the body, not under `config`, which is why
// the patch is spread rather than nested. `expectedUpdatedAt` is the
// `updatedAt` the page loaded (or its last save answered): the server refuses
// a save without it, or with one someone saved past, with 409 "reload" and
// writes nothing (MESITA-5979).
export async function updateEnrichConfig(patch: {
  gatherGoogleImages?: number;
  gatherInstagramDepth?: number;
  imageVisionEnabled?: boolean;
  analyzeGoogleImages?: number;
  analyzeInstagramImages?: number;
  saveTotalImages?: number;
  saveImagesToStorage?: boolean;
  imageAnalysisPrompt?: string;
  imageSortingPrompt?: string;
  perplexityPreset?: PerplexityPreset;
  discoverWebsiteN?: number;
  discoverInstagramN?: number;
  discoverFacebookN?: number;
  discoverOpentableN?: number;
  discoverUbereatsN?: number;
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
  allowAnyGoogleCategory?: boolean;
  consumerCreatePaid?: boolean;
  consumerCreateStartsPerIpHour?: number;
}, expectedUpdatedAt: string | null): Promise<UpdateEnrichConfigResult> {
  const r = await efInvoke<EnrichConfigResponse>(
    "admin-config-update",
    { section: "enricher", ...patch, expectedUpdatedAt },
  );
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: r.data };
}

// The model the Enricher runs by default, for the Models page. A neutral
// module: the kit must not import app routes, and a "use server" file may
// export only async functions.
//
// ENRICHER_TIER_MODELS names the backend's default enricher model
// (DEFAULT_MODELS_CONFIG in supabase/functions/_shared/core/models-config.ts),
// which every Enricher step runs unless models_config.enricher.model says
// otherwise (MESITA-6529); a test on each side (_shared/enrich/enrich-tiers.test.ts,
// lib/synthesis-quality.test.ts) fails if the two drift, because each
// package's CI only runs when its own folder changes.
// "efficient" (MESITA-3945): gpt-6-luna, OpenAI's cheap replacement for
// gpt-4o-mini and gpt-4o (both shut down 2027-01-14), cheaper than either.
// One tier since MESITA-3966.
export const SYNTHESIS_QUALITIES = ["efficient"] as const;
export type SynthesisQuality = (typeof SYNTHESIS_QUALITIES)[number];

export const ENRICHER_TIER_MODELS: Record<SynthesisQuality, string> = {
  efficient: "gpt-6-luna",
};

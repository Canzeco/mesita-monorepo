// Central reader for public.app_config.models_config (admin Models page).
// Binding rule: every serving path that picks an LLM model must
// go through this helper — hardcoded model strings are a compliance bug.
//
// Key read here (20260726010000_models_config_reshape):
//   enricher   : { model }              OpenAI main
//
// The blob has no admin save since the
// `models` config section left (MESITA-7319): it changes by SQL or a migration.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type ModelsConfig = {
  v?: number;
  enricher?: { model?: string };
};

type DefaultModels = Record<"enricher", { model: string }>;

export const DEFAULT_MODELS_CONFIG: DefaultModels = {
  enricher: { model: "gpt-6-luna" },
};

/** OpenAI's moderation model, read by the Edition check
 *  (_shared/integrations/openai/moderation.ts). Fixed in code. */
export const MODERATION_MODEL = "omni-moderation-latest";

function nonEmpty(s: unknown, fallback: string): string {
  return typeof s === "string" && s.trim() !== "" ? s.trim() : fallback;
}

/** Load models_config with hardcoded defaults for any missing key. */
export async function loadModelsConfig(
  admin: SupabaseClient,
): Promise<{
  enricherModel: string;
}> {
  const { data, error } = await admin
    .from("app_config")
    .select("models_config")
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    console.error("[models-config] load:", error.message);
  }
  const raw = (data?.models_config ?? null) as ModelsConfig | null;
  return {
    enricherModel: nonEmpty(raw?.enricher?.model, DEFAULT_MODELS_CONFIG.enricher.model),
  };
}

"use server";

// Server actions for Models Config. Thin wrappers over the admin-* Edge
// Functions via the Result-style efInvoke (never throws) — same contract as the
// other config pages.
//
// models_config: the `models` section of admin-config-get /
// admin-config-update (whole blob). The Enricher's three picks live on
// enrichment_config and go through the `enricher` section as a PATCH of only
// the changed fields (MESITA-2126). Only the web-search preset is read and
// sent: the writing and photos tiers are the one tier (MESITA-3966), named on
// the page, never picked. No client ever touches the DB.
//
// Types + catalogs live in ./types (not here) — "use server" modules may only
// export async functions to the client.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import {
  updateAtlasConfig,
  type PerplexityPreset,
} from "../enricher-config/actions";
import {
  coerceModelsConfig,
  type EnricherModelSettings,
  type ModelsConfig,
} from "./types";

export async function getModelsConfig(): Promise<ActionResult<{ data: ModelsConfig }>> {
  const r = await efInvoke<{ config: unknown }>(
    "admin-config-get",
    { section: "models" },
  );
  if (!r.ok) return { ok: false, error: r.error };
  // The EF returns { config: blob | null }; coerce merges null/partial → defaults.
  return { ok: true, data: coerceModelsConfig(r.data.config) };
}

export async function updateModelsConfig(
  config: ModelsConfig,
): Promise<ActionResult<{ data: ModelsConfig }>> {
  const r = await efInvoke<{ config: unknown }>(
    "admin-config-update",
    { section: "models", config },
  );
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: coerceModelsConfig(r.data.config) };
}

type AtlasModelFields = {
  enrichPerplexityPreset?: PerplexityPreset | null;
};

function toSettings(d: AtlasModelFields): EnricherModelSettings {
  return {
    perplexityPreset: d.enrichPerplexityPreset ?? "pro-search",
  };
}

/** The Enricher's web-search preset — enrichment_config. */
export async function getEnricherModelSettings(): Promise<
  ActionResult<{ data: EnricherModelSettings }>
> {
  const r = await efInvoke<AtlasModelFields>("admin-config-get", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: toSettings(r.data) };
}

/** PATCH only the fields that changed; returns the stored settings. */
export async function updateEnricherModelSettings(
  patch: Partial<EnricherModelSettings>,
): Promise<ActionResult<{ data: EnricherModelSettings }>> {
  const r = await updateAtlasConfig(patch);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: toSettings(r.data) };
}

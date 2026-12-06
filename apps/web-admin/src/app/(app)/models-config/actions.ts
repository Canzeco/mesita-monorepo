"use server";

// Server actions for Models Config. Thin wrappers over the admin-* Edge
// Functions via the Result-style efInvoke (never throws) — same contract as the
// other config pages.
//
// models_config: the `models` section of admin-config-get /
// admin-config-update (whole blob). The Enricher's three picks live on
// enrichment_config and go through the `enricher` section as a PATCH of only
// the changed fields (MESITA-2126). Tiers are normalized here, on the way in
// and on the way out, so a stored legacy "high" never reaches the page and
// never makes it look dirty. No client ever touches the DB.
//
// Types + catalogs live in ./types (not here) — "use server" modules may only
// export async functions to the client.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import { normalizeTier } from "@/lib/synthesis-quality";
import {
  updateAtlasConfig,
  type PerplexityPreset,
} from "../enricher-config/actions";
import {
  coerceModelsConfig,
  type EnricherModelSettings,
  type ModelsConfig,
} from "./types";

// Every read answers the row's `updatedAt` and every save sends it back as
// `expectedUpdatedAt`: the server refuses a save without it, or with one
// someone saved past, with 409 "reload" and writes nothing (MESITA-5979).
type Stamped<T> = ActionResult<{ data: T; updatedAt: string | null }>;

export async function getModelsConfig(): Promise<Stamped<ModelsConfig>> {
  const r = await efInvoke<{ config: unknown; updatedAt?: string | null }>(
    "admin-config-get",
    { section: "models" },
  );
  if (!r.ok) return { ok: false, error: r.error };
  // The EF returns { config: blob | null }; coerce merges null/partial → defaults.
  return { ok: true, data: coerceModelsConfig(r.data.config), updatedAt: r.data.updatedAt ?? null };
}

export async function updateModelsConfig(
  config: ModelsConfig,
  expectedUpdatedAt: string | null,
): Promise<Stamped<ModelsConfig>> {
  const r = await efInvoke<{ config: unknown; updatedAt?: string | null }>(
    "admin-config-update",
    { section: "models", config, expectedUpdatedAt },
  );
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: coerceModelsConfig(r.data.config), updatedAt: r.data.updatedAt ?? null };
}

type AtlasModelFields = {
  enrichSynthesisQuality?: unknown;
  enrichVisionQuality?: unknown;
  enrichPerplexityPreset?: PerplexityPreset | null;
};

function toSettings(d: AtlasModelFields): EnricherModelSettings {
  return {
    synthesisQuality: normalizeTier(d.enrichSynthesisQuality),
    visionQuality: normalizeTier(d.enrichVisionQuality),
    perplexityPreset: d.enrichPerplexityPreset ?? "pro-search",
  };
}

/** Enricher quality tiers + search preset — enrichment_config, tiers normalized. */
export async function getEnricherModelSettings(): Promise<Stamped<EnricherModelSettings>> {
  const r = await efInvoke<AtlasModelFields & { updatedAt?: string | null }>("admin-config-get", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: toSettings(r.data), updatedAt: r.data.updatedAt ?? null };
}

/** PATCH only the fields that changed; returns the stored settings, normalized. */
export async function updateEnricherModelSettings(
  patch: Partial<EnricherModelSettings>,
  expectedUpdatedAt: string | null,
): Promise<Stamped<EnricherModelSettings>> {
  const r = await updateAtlasConfig(patch, expectedUpdatedAt);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: toSettings(r.data), updatedAt: r.data.updatedAt ?? null };
}

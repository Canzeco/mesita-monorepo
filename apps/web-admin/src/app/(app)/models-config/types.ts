// Shared Models Config types, catalogs and pure helpers. Kept OUT of actions.ts
// because that file is a "use server" module (it may only export async
// functions to the client) and it pulls in efInvoke / next/headers — importing
// the catalog or defaults from there would hand the client stubs and crash the
// picker. Same footgun the Memo types file documents.
//
// The page edits two stores (MESITA-2126 remake):
//   app_config.models_config      memo.model (Discovery chat).
//                                 Read by internal-memo-config-get.
//   app_config.enrichment_config  enrichPerplexityPreset (the Enricher's web
//                                 search). Saved as a PATCH through the
//                                 enricher section.
// The Enricher's writing and photos rows run the one tier (MESITA-3966) and
// only name its model; nothing is picked, so no tier is held or sent here.
// Shown read-only: embeddings.model (place search index) and enricher.model
// (the model every Enricher step runs, MESITA-6529), both stored on models_config.
// models_config is saved WHOLE, as exactly these three models plus `v`.
// Coercion drops every other key, so the dead supabase.model, ojo.model,
// enricher.perplexity and memo.perplexity a stored blob may still carry are
// never sent back (MESITA-2136, MESITA-2144).

import type { PerplexityPreset } from "../enricher-config/actions";
import { COST_RATES } from "../enricher-config/cost-model";
import { money } from "@/lib/format";
import { ENRICHER_TIER_MODELS } from "@/lib/synthesis-quality";

/** The Enricher's one live pick — stored on enrichment_config, edited on this page. */
export type EnricherModelSettings = {
  perplexityPreset: PerplexityPreset;
};

/** Enricher web search presets (Perplexity Agents API), labelled in plain words. */
export const ENRICHER_PERPLEXITY_PRESETS: readonly {
  value: PerplexityPreset;
  label: string;
}[] = [
  { value: "fast-search", label: "fast-search · fastest" },
  { value: "pro-search", label: "pro-search · standard" },
  { value: "deep-research", label: "deep-research · slow, costs more" },
  { value: "advanced-deep-research", label: "advanced-deep-research · slowest, costs most" },
];

// The persisted blob (app_config.models_config). See the header for which
// keys are live.
export type ModelsConfig = {
  v: number;
  enricher: { model: string };
  embeddings: { model: string };
  memo: { model: string };
};

// OpenAI chat catalog for the Discovery chat model. Model is stored as a free
// string, so a stored id off this list is shown as current rather than
// silently replaced.
// MESITA-3945 (Pato: "super cheap … efficient"; developers.openai.com pricing
// and deprecations, 2026-11-14): only cheap models, cheapest-first after the
// current default. gpt-4o-mini and gpt-4o shut down 2027-01-14 (replacement
// gpt-6-luna); gpt-5.4-nano on 2027-04-01. Per 1M tokens in / out:
//   gpt-6-luna $0.10 / $0.50 · gpt-4o-mini $0.15 / $0.60
//   gpt-5.6-luna $0.20 / $1.20 · gpt-5.4-nano $0.20 / $1.25
export const OPENAI_CHAT_MODELS = [
  "gpt-6-luna",
  "gpt-5.6-luna",
  "gpt-5.4-nano",
] as const;

// Defaults — mirror the migration's app_config.models_config seed. The server
// coerces a null/partial blob to them; the page never SHOWS them as live.
export const DEFAULT_MODELS_CONFIG: ModelsConfig = {
  v: 1,
  enricher: { model: "gpt-6-luna" },
  embeddings: { model: "text-embedding-3-small" },
  memo: { model: "gpt-6-luna" },
};

/** Merge a null / partial / untrusted blob into a complete, valid config. */
export function coerceModelsConfig(raw: unknown): ModelsConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const obj = (k: string): Record<string, unknown> =>
    (r[k] && typeof r[k] === "object" ? r[k] : {}) as Record<string, unknown>;
  const str = (v: unknown, fb: string): string =>
    typeof v === "string" && v.trim().length > 0 ? v.trim() : fb;
  const d = DEFAULT_MODELS_CONFIG;
  return {
    v: 1,
    enricher: { model: str(obj("enricher").model, d.enricher.model) },
    embeddings: { model: str(obj("embeddings").model, d.embeddings.model) },
    memo: { model: str(obj("memo").model, d.memo.model) },
  };
}

/** The only edit this page makes to models_config: Memo's model. Every other key stays byte-equal. */
export function withMemo(
  cfg: ModelsConfig,
  patch: Partial<ModelsConfig["memo"]>,
): ModelsConfig {
  return { ...cfg, memo: { ...cfg.memo, ...patch } };
}

export function memoDirty(saved: ModelsConfig, next: ModelsConfig): boolean {
  return saved.memo.model !== next.memo.model;
}

/** The enricher fields that changed — the PATCH this page sends, nothing else. */
export function changedEnricherFields(
  saved: EnricherModelSettings,
  next: EnricherModelSettings,
): Partial<EnricherModelSettings> {
  const patch: Partial<EnricherModelSettings> = {};
  if (saved.perplexityPreset !== next.perplexityPreset) {
    patch.perplexityPreset = next.perplexityPreset;
  }
  return patch;
}

// What the one tier costs, from Creation's cost model (one rate card, not two),
// in the console's one money format: "~US$0.0015", never a bare "$" (MESITA-5759).
const TIER_PRICE: Record<"writing" | "photos", string> = {
  writing: `~${money(COST_RATES.synthEfficient * 100, "USD", { digits: 4 })} per place`,
  photos: `~${money(COST_RATES.visionEfficient * 100, "USD", { digits: 4 })} per photo`,
};

/** The model a tier row runs and what it costs (one tier since MESITA-3966).
 *  `model` is the saved models_config.enricher.model, which every Enricher
 *  step runs (MESITA-6529); the rate card prices only the default model, so
 *  another one shows without a price rather than the default's. */
export function tierLabel(row: "writing" | "photos", model?: string | null): string {
  const runs = model || ENRICHER_TIER_MODELS.efficient;
  return runs === ENRICHER_TIER_MODELS.efficient
    ? `${runs} · ${TIER_PRICE[row]}`
    : `${runs} · not on the rate card`;
}

type Saved<T> = { ok: true; data: T; updatedAt: string | null } | { ok: false; error: string };

/**
 * The row stamp the page loaded, from its two reads (models_config and
 * enrichment_config share the one app_config row, so one stamp). Two reads
 * that straddle a save answer different stamps: the earlier one is kept, so
 * the half read before that save can never be written over it (the server
 * answers 409 "reload"). A read with no stamp gives none, which the server
 * refuses the same way (MESITA-5979).
 */
export function loadedStamp(a: string | null, b: string | null): string | null {
  if (!a || !b) return null;
  return Date.parse(b) < Date.parse(a) ? b : a;
}

export type SaveOutcome = {
  savedModels: ModelsConfig;
  savedEnricher: EnricherModelSettings;
  modelsSaved: boolean;
  enricherSaved: boolean;
  modelsError: string | null;
  enricherError: string | null;
  /** The row's stamp after the save: the next save sends it. */
  stamp: string | null;
};

/**
 * Save what changed, in two independent halves: Memo's model (models_config,
 * whole blob) then the Enricher's (enrichment_config, PATCH of changed fields).
 * A failure in one half never stops the other, and a half that saved keeps its
 * new baseline either way. Each half sends the row's stamp as the server last
 * answered it: the page's, then the one the models half's save returned, since
 * both halves live on the one app_config row (MESITA-5979).
 */
export async function runSave(
  state: {
    savedModels: ModelsConfig;
    nextModels: ModelsConfig;
    savedEnricher: EnricherModelSettings;
    nextEnricher: EnricherModelSettings;
    stamp: string | null;
  },
  io: {
    updateModels: (cfg: ModelsConfig, stamp: string | null) => Promise<Saved<ModelsConfig>>;
    updateEnricher: (
      patch: Partial<EnricherModelSettings>,
      stamp: string | null,
    ) => Promise<Saved<EnricherModelSettings>>;
  },
): Promise<SaveOutcome> {
  const out: SaveOutcome = {
    savedModels: state.savedModels,
    savedEnricher: state.savedEnricher,
    modelsSaved: false,
    enricherSaved: false,
    modelsError: null,
    enricherError: null,
    stamp: state.stamp,
  };
  if (memoDirty(state.savedModels, state.nextModels)) {
    const r = await io.updateModels(state.nextModels, out.stamp);
    if (r.ok) {
      out.savedModels = r.data;
      out.modelsSaved = true;
      out.stamp = r.updatedAt;
    } else {
      out.modelsError = r.error;
    }
  }
  const patch = changedEnricherFields(state.savedEnricher, state.nextEnricher);
  if (Object.keys(patch).length > 0) {
    const r = await io.updateEnricher(patch, out.stamp);
    if (r.ok) {
      out.savedEnricher = r.data;
      out.enricherSaved = true;
      out.stamp = r.updatedAt;
    } else {
      out.enricherError = r.error;
    }
  }
  return out;
}

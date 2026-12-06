import { describe, expect, it, vi } from "vitest";
import {
  changedEnricherFields,
  coerceModelsConfig,
  DEFAULT_MODELS_CONFIG,
  loadedStamp,
  runSave,
  withMemo,
  type EnricherModelSettings,
  type ModelsConfig,
} from "./types";

const ENRICHER: EnricherModelSettings = {
  synthesisQuality: "efficient",
  visionQuality: "efficient",
  perplexityPreset: "pro-search",
};

describe("coerceModelsConfig", () => {
  it("resolves a null blob to the defaults", () => {
    expect(coerceModelsConfig(null)).toEqual(DEFAULT_MODELS_CONFIG);
  });

  it("drops the dead keys a stored blob may still carry, so a save never sends them back", () => {
    const cfg = coerceModelsConfig({
      v: 1,
      supabase: { model: "gpt-4.1" },
      ojo: { model: "gpt-4o" },
      enricher: { model: "gpt-4.1-mini", perplexity: "sonar" },
      memo: { model: "gpt-4o", perplexity: "sonar" },
      stories: { model: "gpt-6-luna" },
    });
    expect(cfg).toEqual({
      v: 1,
      enricher: { model: "gpt-4.1-mini" },
      embeddings: DEFAULT_MODELS_CONFIG.embeddings,
      memo: { model: "gpt-4o" },
    });
  });

  it("is idempotent, so a save never drifts a value it did not touch", () => {
    const raw = { enricher: { model: "gpt-4.1" }, memo: { model: "x-1" } };
    const once = coerceModelsConfig(raw);
    expect(coerceModelsConfig(once)).toEqual(once);
  });
});

describe("withMemo", () => {
  it("changes Memo's model and leaves every other key byte-equal", () => {
    const cfg = coerceModelsConfig({
      enricher: { model: "gpt-4.1-mini" },
      embeddings: { model: "text-embedding-3-large" },
    });
    const next = withMemo(cfg, { model: "gpt-4o" });
    expect(next.memo).toEqual({ ...cfg.memo, model: "gpt-4o" });
    const { memo: _a, ...restBefore } = cfg;
    const { memo: _b, ...restAfter } = next;
    expect(JSON.stringify(restAfter)).toBe(JSON.stringify(restBefore));
  });
});

describe("changedEnricherFields", () => {
  it("is empty when nothing changed", () => {
    expect(changedEnricherFields(ENRICHER, { ...ENRICHER })).toEqual({});
  });

  it("carries only the changed field", () => {
    expect(
      changedEnricherFields(ENRICHER, { ...ENRICHER, perplexityPreset: "deep-research" }),
    ).toEqual({ perplexityPreset: "deep-research" });
  });
});

const S0 = "2026-12-04T10:00:00.000Z";
const S1 = "2026-12-04T10:00:01.000Z";
const S2 = "2026-12-04T10:00:02.000Z";

describe("runSave", () => {
  const savedModels = coerceModelsConfig(null);
  const nextModels: ModelsConfig = withMemo(savedModels, { model: "gpt-5.6-luna" });
  const nextEnricher: EnricherModelSettings = { ...ENRICHER, perplexityPreset: "deep-research" };

  it("saves nothing when nothing changed", async () => {
    const updateModels = vi.fn();
    const updateEnricher = vi.fn();
    const out = await runSave(
      { savedModels, nextModels: savedModels, savedEnricher: ENRICHER, nextEnricher: ENRICHER, stamp: S0 },
      { updateModels, updateEnricher },
    );
    expect(updateModels).not.toHaveBeenCalled();
    expect(updateEnricher).not.toHaveBeenCalled();
    expect(out.modelsSaved || out.enricherSaved).toBe(false);
  });

  it("saves both halves and returns both new baselines", async () => {
    const out = await runSave(
      { savedModels, nextModels, savedEnricher: ENRICHER, nextEnricher, stamp: S0 },
      {
        updateModels: async (cfg) => ({ ok: true, data: cfg, updatedAt: S1 }),
        updateEnricher: async (patch) => ({ ok: true, data: { ...ENRICHER, ...patch }, updatedAt: S2 }),
      },
    );
    expect(out.savedModels.memo.model).toBe("gpt-5.6-luna");
    expect(out.savedEnricher.perplexityPreset).toBe("deep-research");
    expect(out.modelsError ?? out.enricherError).toBeNull();
  });

  it("still saves the Enricher when the models half fails", async () => {
    const updateEnricher = vi.fn(async (patch: Partial<EnricherModelSettings>) => ({
      ok: true as const,
      data: { ...ENRICHER, ...patch },
      updatedAt: S1,
    }));
    const out = await runSave(
      { savedModels, nextModels, savedEnricher: ENRICHER, nextEnricher, stamp: S0 },
      { updateModels: async () => ({ ok: false, error: "boom" }), updateEnricher },
    );
    // The models half failed, so the Enricher half sends the page's stamp.
    expect(updateEnricher).toHaveBeenCalledWith({ perplexityPreset: "deep-research" }, S0);
    expect(out.modelsError).toBe("boom");
    expect(out.savedModels).toBe(savedModels);
    expect(out.enricherSaved).toBe(true);
    expect(out.savedEnricher.perplexityPreset).toBe("deep-research");
  });

  it("keeps the models baseline when only the Enricher half fails", async () => {
    const out = await runSave(
      { savedModels, nextModels, savedEnricher: ENRICHER, nextEnricher, stamp: S0 },
      {
        updateModels: async (cfg) => ({ ok: true, data: cfg, updatedAt: S1 }),
        updateEnricher: async () => ({ ok: false, error: "nope" }),
      },
    );
    expect(out.modelsSaved).toBe(true);
    expect(out.savedModels.memo.model).toBe("gpt-5.6-luna");
    expect(out.enricherError).toBe("nope");
    expect(out.savedEnricher).toBe(ENRICHER);
  });
});

describe("the row stamp a Models save carries (MESITA-5979)", () => {
  const savedModels = coerceModelsConfig(null);
  const nextModels: ModelsConfig = withMemo(savedModels, { model: "gpt-5.6-luna" });
  const nextEnricher: EnricherModelSettings = { ...ENRICHER, perplexityPreset: "deep-research" };

  it("sends the page's stamp, then the one the models half answered, and keeps the last", async () => {
    const updateModels = vi.fn(async (cfg: ModelsConfig) => ({ ok: true as const, data: cfg, updatedAt: S1 }));
    const updateEnricher = vi.fn(async (patch: Partial<EnricherModelSettings>) => ({
      ok: true as const,
      data: { ...ENRICHER, ...patch },
      updatedAt: S2,
    }));
    const out = await runSave(
      { savedModels, nextModels, savedEnricher: ENRICHER, nextEnricher, stamp: S0 },
      { updateModels, updateEnricher },
    );
    expect(updateModels).toHaveBeenCalledWith(nextModels, S0);
    expect(updateEnricher).toHaveBeenCalledWith({ perplexityPreset: "deep-research" }, S1);
    expect(out.stamp).toBe(S2);
  });

  it("keeps the page's stamp when nothing saved", async () => {
    const out = await runSave(
      { savedModels, nextModels, savedEnricher: ENRICHER, nextEnricher: ENRICHER, stamp: S0 },
      { updateModels: async () => ({ ok: false, error: "config changed, reload" }), updateEnricher: vi.fn() },
    );
    expect(out.stamp).toBe(S0);
  });

  it("loads the earlier of the two reads' stamps, and none when either read has none", () => {
    expect(loadedStamp(S0, S0)).toBe(S0);
    expect(loadedStamp(S1, S0)).toBe(S0);
    expect(loadedStamp(S0, S1)).toBe(S0);
    expect(loadedStamp(null, S0)).toBeNull();
    expect(loadedStamp(S0, null)).toBeNull();
  });
});

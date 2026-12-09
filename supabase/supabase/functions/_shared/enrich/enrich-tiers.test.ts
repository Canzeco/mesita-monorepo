// MESITA-3966 — the Enricher has ONE quality tier, efficient; MESITA-6529 —
// every Enricher step runs the Models page's model (models_config.enricher.model).
//
// 1. A stored retired tier (economy, standard, high) reads as efficient.
// 2. The admin page names the tier's model as ENRICHER_TIER_MODELS; this pins
//    it to the backend's code-default enricher model from this side (web-admin
//    pins it from its side too, because each package's CI only runs when its
//    own folder changes).
import { assert, assertEquals } from "jsr:@std/assert@1";
import { normalizeEnrichmentConfig } from "./enrichment-config.ts";
import { DEFAULT_MODELS_CONFIG } from "../core/models-config.ts";

const ADMIN_TYPES = new URL(
  "../../../../../apps/web-admin/src/lib/synthesis-quality.ts",
  import.meta.url,
);

Deno.test("every stored tier, retired or unknown, reads as efficient", () => {
  for (const q of ["economy", "standard", "high", "ultra"]) {
    const cfg = normalizeEnrichmentConfig({ enrichSynthesisQuality: q, enrichVisionQuality: q });
    assertEquals(cfg.enrichSynthesisQuality, "efficient");
    assertEquals(cfg.enrichVisionQuality, "efficient");
  }
});

Deno.test("the admin Models page names the backend's default enricher model for the one tier", async () => {
  const src = await Deno.readTextFile(ADMIN_TYPES);
  const block = src.match(/ENRICHER_TIER_MODELS[^=]*=\s*\{([\s\S]*?)\}/)?.[1];
  assert(block, "ENRICHER_TIER_MODELS not found in the admin lib/synthesis-quality.ts");
  const pairs = [...block.matchAll(/(\w+):\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]);
  assert(pairs.length >= 1, "parsed no tier — the pin would pass vacuously");
  assertEquals(Object.fromEntries(pairs), { efficient: DEFAULT_MODELS_CONFIG.enricher.model });
});

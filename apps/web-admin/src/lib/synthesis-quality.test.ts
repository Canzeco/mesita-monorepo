import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ENRICHER_TIER_MODELS } from "./synthesis-quality";

// The backend's default enricher model, read from the supabase package
// (MESITA-6529: every Enricher step runs models_config.enricher.model, whose
// code default lives in models-config.ts). The supabase side pins the same
// pair (_shared/enrich/enrich-tiers.test.ts); this half runs when only
// web-admin changes.
const BACKEND = join(
  __dirname,
  "../../../../supabase/supabase/functions/_shared/core/models-config.ts",
);

describe("ENRICHER_TIER_MODELS", () => {
  it("names the backend's default enricher model for the one tier", () => {
    const src = readFileSync(BACKEND, "utf8");
    const model = src.match(/enricher:\s*\{\s*model:\s*"([^"]+)"/)?.[1];
    expect(model, "the enricher default not found in models-config.ts").toBeTruthy();
    expect(ENRICHER_TIER_MODELS).toEqual({ efficient: model });
  });
});

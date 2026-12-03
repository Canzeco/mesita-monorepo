// Supabase Edge Function — admin-web-get-families
//
// Read-only taxonomy for Configurations › Atlas. One caller: that page.
// The Mesita Families, the Google categories Mesita allows (MESITA-4576),
// and the tag catalog — all live tables (MESITA-2891) — plus the field limits
// Atlas edits (MESITA-4581): Create's, Enrich's and the hard maximum for
// families, Presentation characters and tags.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import {
  fetchGoogleCategories,
  fetchPlaceFamilies,
} from "../_shared/places/categories.ts";
import { buildFamiliesMap } from "../_shared/places/families-map.ts";
import { fetchPlaceTags } from "../_shared/places/tags.ts";
import { fieldLimitsView, loadEnrichmentConfig } from "../_shared/enrich/enrichment-config.ts";

serveJson("admin-web-get-families", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const [googleCategories, families, tags, enrichment] = await Promise.all([
    fetchGoogleCategories(admin),
    fetchPlaceFamilies(admin),
    fetchPlaceTags(admin),
    loadEnrichmentConfig(admin),
  ]);
  if (googleCategories.length === 0 || families.length === 0) {
    return json({ ok: false, error: "Atlas vocabulary unavailable" }, 500);
  }
  return json({
    ok: true,
    ...buildFamiliesMap(families, googleCategories, tags),
    limits: fieldLimitsView(enrichment),
  });
});

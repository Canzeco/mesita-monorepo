// Supabase Edge Function — admin-families-get
//
// Read-only taxonomy for Settings › Places › Categories. One caller: that page.
// The Mesita Families, the Google categories Mesita allows (MESITA-4576),
// and the tag catalog — all live tables (MESITA-2891) — plus the field limits
// Atlas edits (MESITA-4581): Create's, Enrich's and the hard maximum for
// families, Presentation characters and tags. Beside the limits, the row's
// `updatedAt`: the Limits save sends it back as `expectedUpdatedAt`, and a
// page someone saved under is refused instead of written over (MESITA-5979).
// The limits and the stamp come from one read, so they always match; a read
// that fails answers no limits, never the defaults dressed as live values.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import {
  fetchGoogleCategories,
  fetchPlaceFamilies,
} from "../_shared/places/categories.ts";
import { buildFamiliesMap } from "../_shared/places/families-map.ts";
import { fetchPlaceTags } from "../_shared/places/tags.ts";
import { fieldLimitsView, normalizeEnrichmentConfig } from "../_shared/enrich/enrichment-config.ts";
import { readAppConfig } from "../_shared/admin/write-config.ts";

serveJson("admin-families-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const [googleCategories, families, tags, config] = await Promise.all([
    fetchGoogleCategories(admin),
    fetchPlaceFamilies(admin),
    fetchPlaceTags(admin),
    readAppConfig(admin, "enrichment_config, updated_at", "enrichment_config_read"),
  ]);
  const row = config.ok ? config.row : null;
  if (googleCategories.length === 0 || families.length === 0) {
    return json({ ok: false, error: "Atlas vocabulary unavailable" }, 500);
  }
  return json({
    ok: true,
    ...buildFamiliesMap(families, googleCategories, tags),
    limits: row ? fieldLimitsView(normalizeEnrichmentConfig(row.enrichment_config)) : null,
    updatedAt: typeof row?.updated_at === "string" ? row.updated_at : null,
  });
});

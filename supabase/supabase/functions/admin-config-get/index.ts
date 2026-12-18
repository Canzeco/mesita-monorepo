// Supabase Edge Function — admin-config-get
//
// THE admin config read. Two behaviours, one door (MESITA-1724):
//
//   { }                  the Crenup payload below — enrichment config,
//                        triggers, and the two read-only
//                        meta blocks. Unchanged, and deliberately NOT a
//                        section: there is no admin-web-get-enricher-config
//                        because this IS the Crenup page's load.
//   { runSpend: true }   the same payload plus `runSpend`, the recorded cost
//                        of the last 30 days of builds (the Cost page).
//   { section: "<key>" } one section of public.app_config —
//                        { ok, config, updatedAt }, per
//                        _shared/admin/config-sections.ts (discovery, enricher,
//                        reservations, notifications, money, checkout_copy, edition; another key
//                        is 400).
//
// The payload carried autoVerifyAiCall / autoVerifyAiEmail until MESITA-2106:
// the MVP has no business app, so no one proves ownership and the Creation
// page lost its Verification card.
//
// Auth: caller's JWT email must be in public.super_admins.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonError, jsonOk, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { readConfigSection } from "../_shared/admin/config-sections.ts";
import {
  enrichmentTriggersMeta,
  normalizeEnrichmentTriggers,
} from "../_shared/enrich/enrich-triggers.ts";
import { normalizeEnrichmentConfig } from "../_shared/enrich/enrichment-config.ts";
import { crenupPromptsMeta } from "../_shared/enrich/crenup-prompts.ts";
import { modelsMeta } from "../_shared/admin/models-meta.ts";
import { readRunSpend } from "../_shared/admin/run-spend.ts";

serveJson("admin-config-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  // Body is OPTIONAL: the Crenup page has always posted `{}`, and an absent or
  // unparseable body must keep meaning "the whole payload", not a 400.
  const body = await readJsonOr<{ section?: unknown; runSpend?: unknown }>(req, {});
  const key = typeof body.section === "string" ? body.section.trim() : "";
  if (key) return await readConfigSection(admin, key);

  const { data, error } = await admin
    .from("app_config")
    .select(
      "enrichment_config, enrichment_triggers, updated_at",
    )
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    return jsonError(`settings_read: ${error.message}`, 500);
  }
  if (!data) {
    return jsonError("app_config missing", 500);
  }

  const enrichmentConfig = normalizeEnrichmentConfig(
    (data as { enrichment_config?: unknown }).enrichment_config,
  );

  return jsonOk({
    ...enrichmentConfig,
    enrichmentTriggersMeta: enrichmentTriggersMeta(),
    // Read-only: the prompts the Enricher actually sends, imported from the same
    // constants the pipeline calls. The console renders these; it keeps no copy.
    crenupPromptsMeta: crenupPromptsMeta(),
    // Read-only too (MESITA-7327): every model Mesita runs, as the code reads it.
    modelsMeta: await modelsMeta(admin),
    enrichmentTriggers: normalizeEnrichmentTriggers(
      (data as { enrichment_triggers?: unknown }).enrichment_triggers ?? null,
    ),
    updatedAt: data.updated_at,
    // Only the Cost page asks (MESITA-7329): what the last 30 days of builds
    // really cost, or `{ error }` when the runs could not be read.
    ...(body.runSpend === true ? { runSpend: await readRunSpend(admin) } : {}),
  });
});

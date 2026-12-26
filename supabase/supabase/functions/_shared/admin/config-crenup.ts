// _shared/admin/config-crenup.ts — the Crenup payload of admin-config-get.
//
// What `{ }` answers on admin-config-get (MESITA-1724): the enrichment config
// and triggers of public.app_config, with the read-only meta blocks the
// console renders and keeps no copy of. It is deliberately NOT a section of
// _shared/admin/config-sections.ts: this IS the Crenup page's load.
// `{ runSpend: true }` adds `runSpend`, the recorded cost of the last 30 days
// of builds (the Cost page).
//
// The payload carried autoVerifyAiCall / autoVerifyAiEmail until MESITA-2106:
// the MVP then had no business app, so no one proved ownership and the
// Creation page lost its Verification card.
//
// The row is read through readAppConfig, the one app_config read
// (MESITA-7825): the index holds no query of its own.
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { jsonOk } from "../core/http.ts";
import { crenupPromptsMeta } from "../enrich/crenup-prompts.ts";
import { enrichmentTriggersMeta, normalizeEnrichmentTriggers } from "../enrich/enrich-triggers.ts";
import { normalizeEnrichmentConfig } from "../enrich/enrichment-config.ts";
import { appConfigMissing } from "./config-section-base.ts";
import { modelsMeta } from "./models-meta.ts";
import { readRunSpend } from "./run-spend.ts";
import { readAppConfig } from "./write-config.ts";

/** The whole Crenup payload, or the 500 the read answered. */
export async function readCrenupPayload(
  admin: SupabaseClient,
  opts: { runSpend: boolean },
): Promise<Response> {
  const res = await readAppConfig(
    admin,
    "enrichment_config, enrichment_triggers, updated_at",
    "settings_read",
  );
  if (!res.ok) return res.response;
  if (!res.row) return appConfigMissing();
  const row = res.row;

  const enrichmentConfig = normalizeEnrichmentConfig(row.enrichment_config);

  return jsonOk({
    ...enrichmentConfig,
    enrichmentTriggersMeta: enrichmentTriggersMeta(),
    // Read-only: the prompts the Enricher actually sends, imported from the same
    // constants the pipeline calls. The console renders these; it keeps no copy.
    crenupPromptsMeta: crenupPromptsMeta(),
    // Read-only too (MESITA-7327): every model Mesita runs, as the code reads it.
    modelsMeta: await modelsMeta(admin),
    enrichmentTriggers: normalizeEnrichmentTriggers(row.enrichment_triggers ?? null),
    updatedAt: row.updated_at,
    // Only the Cost page asks (MESITA-7329): what the last 30 days of builds
    // really cost, or `{ error }` when the runs could not be read.
    ...(opts.runSpend ? { runSpend: await readRunSpend(admin) } : {}),
  });
}

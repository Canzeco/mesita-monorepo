// Persist business-console corrections: write the pin (MESITA-2029).
//
// A business edit is authoritative for its own place. The Enricher must not
// clobber it on the next scheduled run — so every correctable field the
// console writes gets a `business`-sourced pin in `enrichment_sources.pins`.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  buildFieldPin,
  carryFieldPins,
  correctableFieldsInPatch,
  mergeFieldPin,
  readFieldPins,
} from "../enrich/enrich-corrections.ts";
import { writePlaceEnrichmentSources } from "./place-doc.ts";
import { readPlaces } from "./place-read.ts";

export async function persistBusinessFieldPins(
  admin: SupabaseClient,
  placeId: string,
  patch: Record<string, unknown>,
  /** An owner's save is `business` and never expires (MESITA-6182); an operator's is `admin` and runs out like any other pin. */
  actor: "owner" | "admin" = "admin",
): Promise<{ ok: true } | { ok: false; error: string }> {
  const fields = correctableFieldsInPatch(patch);
  if (fields.length === 0) return { ok: true };

  const { data: row, error: readErr } = await readPlaces(admin, "enrichment_sources", { raw: true })
    .eq("id", placeId)
    .maybeSingle();
  if (readErr) return { ok: false, error: readErr.message };
  if (!row) return { ok: false, error: "place_profiles row missing" };

  const nowIso = new Date().toISOString();
  let pins = readFieldPins(
    (row as { enrichment_sources?: unknown }).enrichment_sources,
  );
  for (const field of fields) {
    pins = mergeFieldPin(
      pins,
      field,
      buildFieldPin(actor === "owner" ? "business" : "admin", 1, nowIso),
    );
  }

  const rawSources = (row as { enrichment_sources?: unknown }).enrichment_sources;
  const baseSources = rawSources && typeof rawSources === "object"
    ? { ...(rawSources as Record<string, unknown>) }
    : {};
  const sources = carryFieldPins(baseSources, pins);

  const { error: writeErr } = await writePlaceEnrichmentSources(admin, placeId, sources);
  if (writeErr) return { ok: false, error: writeErr.message };
  return { ok: true };
}

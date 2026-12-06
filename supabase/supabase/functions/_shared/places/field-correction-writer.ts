// Persist business-console corrections: write the pin (MESITA-2029).
//
// A business edit is authoritative for its own place. The Enricher must not
// clobber it on the next scheduled run — so every correctable field the
// console writes gets a `business`-sourced pin in `enrichment_sources.pins`.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { buildFieldPin, correctableFieldsInPatch } from "../enrich/enrich-corrections.ts";
import { writePlaceEnrichmentPins } from "./place-doc.ts";

export async function persistBusinessFieldPins(
  admin: SupabaseClient,
  placeId: string,
  patch: Record<string, unknown>,
  /** An owner's save is `business` and never expires (MESITA-6182); an operator's is `admin` and runs out like any other pin. */
  actor: "owner" | "admin" = "admin",
): Promise<{ ok: true } | { ok: false; error: string }> {
  const fields = correctableFieldsInPatch(patch);
  if (fields.length === 0) return { ok: true };

  const nowIso = new Date().toISOString();
  const changed: Record<string, unknown> = {};
  for (const field of fields) changed[field] = buildFieldPin(actor === "owner" ? "business" : "admin", 1, nowIso);

  // Only the pins this edit set go to the database, merged key by key in one
  // SQL call: a concurrent edit of another field or key is not overwritten.
  const { error: writeErr } = await writePlaceEnrichmentPins(admin, placeId, changed);
  if (writeErr) return { ok: false, error: writeErr.message };
  return { ok: true };
}

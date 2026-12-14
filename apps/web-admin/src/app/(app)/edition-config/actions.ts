"use server";

// Server actions for Edition (MESITA-6908). Thin wrappers over the `edition`
// section of admin-config-get / admin-config-update, which read and write
// app_config.edition_config. The read also carries the ranges, the category
// list and the refusals trail. No client ever touches the DB.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import {
  coerceCategories,
  coerceConfig,
  coerceLimits,
  coerceRefusals,
  type EditionCategory,
  type EditionConfig,
  type EditionLimits,
  type EditionRefusals,
} from "./catalog";

type Wire = { config: unknown; updatedAt: string | null; limits?: unknown; categories?: unknown; refusals?: unknown };

export type EditionLoad = ActionResult<{
  config: EditionConfig;
  updatedAt: string | null;
  limits: EditionLimits;
  categories: EditionCategory[];
  refusals: EditionRefusals;
}>;

export async function getEditionConfig(): Promise<EditionLoad> {
  const r = await efInvoke<Wire>("admin-config-get", { section: "edition" });
  if (!r.ok) return { ok: false, error: r.error };
  return {
    ok: true,
    config: coerceConfig(r.data.config),
    updatedAt: r.data.updatedAt ?? null,
    limits: coerceLimits(r.data.limits),
    categories: coerceCategories(r.data.categories),
    refusals: coerceRefusals(r.data.refusals),
  };
}

/** `changes` holds only the keys this save changed; `expectedUpdatedAt` is
 *  the `updatedAt` the page loaded. The server refuses a save without it, or
 *  with one someone saved past, with 409 "reload" and writes nothing. */
export async function updateEditionConfig(
  changes: Partial<EditionConfig>,
  expectedUpdatedAt: string | null,
): Promise<ActionResult<{ config: EditionConfig; updatedAt: string | null }>> {
  const r = await efInvoke<Wire>("admin-config-update", { section: "edition", config: changes, expectedUpdatedAt });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: coerceConfig(r.data.config), updatedAt: r.data.updatedAt ?? null };
}

"use server";

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import type { FamiliesMap, FieldLimits } from "./highlight";

export async function getFamiliesMap(): Promise<
  ActionResult<FamiliesMap & { limits: FieldLimits | null; updatedAt: string | null }>
> {
  const r = await efInvoke<FamiliesMap & { ok: boolean; limits?: FieldLimits | null; updatedAt?: string | null }>(
    "admin-families-get",
    {},
  );
  if (!r.ok) return { ok: false, error: r.error };
  if (!r.data.families?.length) {
    return { ok: false, error: "Families did not load." };
  }
  return {
    ok: true,
    families: r.data.families,
    enabledCategories: r.data.enabledCategories ?? [],
    notAllowedCategories: r.data.notAllowedCategories ?? [],
    tags: r.data.tags ?? [],
    limits: r.data.limits ?? null,
    updatedAt: r.data.updatedAt ?? null,
  };
}

/** The six Categories limits as the `enricher` config section takes them (MESITA-4581). */
export type FieldLimitsPatch = {
  createFamiliesMax?: number;
  enrichFamiliesMax?: number;
  createPresentationMaxChars?: number;
  enrichPresentationMaxChars?: number;
  createTagsMax?: number;
  enrichTagsMax?: number;
};

/** `expectedUpdatedAt` is the `updatedAt` the page loaded (or its last save
 *  answered): the server refuses a save without it, or with one someone saved
 *  past, with 409 "reload" and writes nothing (MESITA-5979). */
export async function saveFieldLimits(
  patch: FieldLimitsPatch,
  expectedUpdatedAt: string | null,
): Promise<ActionResult<{ updatedAt: string | null }>> {
  const r = await efInvoke<{ updatedAt?: string | null }>("admin-config-update", {
    section: "enricher",
    ...patch,
    expectedUpdatedAt,
  });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, updatedAt: r.data.updatedAt ?? null };
}

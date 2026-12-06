// Place URL slug generation + uniqueness check (service-role client).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPlaces } from "./place-read.ts";

export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function ensureUniqueSlug(
  admin: SupabaseClient,
  base: string,
): Promise<string> {
  const root = base || `place-${Date.now()}`;
  let candidate = root;
  for (let i = 0; i < 5; i += 1) {
    const { data, error } = await readPlaces(admin, "id").eq("slug", candidate)
      .maybeSingle();
    // A failed lookup says nothing about the slug: never call it free.
    if (error) throw new Error(`slug lookup failed: ${error.message}`);
    if (!data) return candidate;
    candidate = `${root}-${Math.random().toString(36).slice(2, 6)}`;
  }
  return `${root}-${Date.now()}`;
}

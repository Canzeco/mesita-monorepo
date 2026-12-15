// Blob-normalizer primitives. They live here because a "use server"
// actions.ts may export only async functions, and supabase-ef.ts is generated.
// Mirrors num and asRecord in
// supabase/supabase/functions/_shared/core/config-coerce.ts; change both.

export function num(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** A plain object: not null and not an array. */
export function isRecord(raw: unknown): raw is Record<string, unknown> {
  return !!raw && typeof raw === "object" && !Array.isArray(raw);
}

/** A plain object, else `{}`. An array reads as `{}`, so every key takes
 *  its default instead of indexing an array as if it were a section. */
export function asRecord(raw: unknown): Record<string, unknown> {
  return isRecord(raw) ? raw : {};
}
